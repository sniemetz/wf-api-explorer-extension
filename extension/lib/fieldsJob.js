import { pullFields } from './fieldPull.js';
import { AuthError } from './instanceApi.js';

export const STATUS_KEY = 'fieldsStatus';

// Runs the field pull inside the service worker so it survives the popup closing.
// Progress and result live in storage so any popup instance can show them (same idea as refreshJob.js).
export function createFieldsJob({ api, fieldStore, instanceStore, storage, now = Date.now, pageSize }) {
  let inFlight = null;

  const read = async () => (await storage.get(STATUS_KEY))[STATUS_KEY];
  const write = (status) => storage.set({ [STATUS_KEY]: status });

  // A 'running' status with no run in this worker belongs to a dead worker.
  const ready = (async () => {
    const status = await read();
    if (status?.state === 'running') {
      await write({ state: 'failed', instanceId: status.instanceId, reason: 'interrupted', finishedAt: now(), seen: false });
    }
  })();

  function start(instanceId, origin, version) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      await ready;
      await write({ state: 'running', instanceId });
      let status;
      try {
        const result = await pullFields({
          api, origin, version, pageSize,
          onPage: (page) => write({ state: 'running', instanceId, page }),
        });
        const at = now();
        await fieldStore.save(instanceId, { fields: result.fields, byObject: result.byObject, version }, at);
        await instanceStore.patch(instanceId, { fieldsFetchedAt: at, fieldsVersion: version });
        status = { state: 'done', instanceId, fieldCount: Object.keys(result.fields).length, finishedAt: at, seen: false };
      } catch (err) {
        status = { state: 'failed', instanceId, reason: err instanceof AuthError ? 'auth' : 'network', finishedAt: now(), seen: false };
      }
      await write(status);
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  return { start, ready };
}

export function describeFieldsStatus(status) {
  if (!status) return { busy: false, text: '' };
  if (status.state === 'running') {
    return { busy: true, text: status.page ? `Pulling custom fields, page ${status.page}` : 'Pulling custom fields' };
  }
  if (status.state === 'failed') {
    const text = {
      auth: 'Session expired. Reconnect the instance.',
      interrupted: 'Pull was interrupted. Stored fields kept.',
    }[status.reason] ?? 'Could not reach Workfront. Stored fields kept.';
    return { busy: false, text };
  }
  const n = status.fieldCount ?? 0;
  return { busy: false, text: n === 0 ? 'No custom fields found' : `${n} custom field${n === 1 ? '' : 's'}` };
}

// Bottom-row line: the transient status only for the selected instance, else the stored count of that instance.
export function bottomStatus({ status, selectedId, storedCount }) {
  if (!selectedId) return { text: '', busy: false };
  if (status?.text && status.instanceId === selectedId) return { text: status.text, busy: !!status.busy };
  if (storedCount == null) return { text: '', busy: false };
  return { text: describeFieldsStatus({ state: 'done', fieldCount: storedCount }).text, busy: false };
}
