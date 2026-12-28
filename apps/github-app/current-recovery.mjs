// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
import { D1AuthorizationStore } from './authorization-storage.mjs';
import { D1CommercialStore } from './commercial-storage.mjs';
import { D1AppStore } from './storage.mjs';
import { D1ManageStore } from '../app/src/lib/manage/store.mjs';

const text = value => typeof value === 'string' && value.trim().length > 0;
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const interpretationKeys = ['source', 'schema', 'seal', 'configuration'];
const refuse = () => Object.assign(new TypeError('Recovery requires a qualified whole image and its matched isolated import.'), { code: 'E_CURRENT_RECOVERY_INPUT' });

/**
 * Prepare the actual whole image in place after an independently qualified import. The trusted operator
 * supplies the exact APP_DB binding and evidence from the source admission and import readback. This
 * checks their join; it cannot establish a provider frontier, credentials, or target isolation from SQL.
 * The receipt is for this local preparation only. Keep ingress, Queue, scheduled maintenance and other
 * writers held through reconciliation. An interrupted preparation can rerun on the same isolated image.
 *
 * @param {{database: object, survivor: {databaseId: string, imageSha256: string, qualification: string,
 * frontier: string, interpretation: {source: string, schema: string, seal: string, configuration: string}},
 * target: {databaseId: string, imageSha256: string, importedAt: string, readback: string,
 * interpretation: {source: string, schema: string, seal: string, configuration: string}},
 * checkpoint: (receipt: object) => Promise<void>}} options
 */
export async function prepareCurrentImageRecovery({ database, survivor, target, checkpoint }) {
  const evaluationAt = new Date().toISOString();
  if (typeof database?.prepare !== 'function' || typeof database?.batch !== 'function' || typeof checkpoint !== 'function'
    || !text(survivor?.databaseId) || !digest(survivor.imageSha256) || !text(survivor.qualification) || !text(survivor.frontier)
    || !text(target?.databaseId) || target.databaseId === survivor.databaseId || target.imageSha256 !== survivor.imageSha256
    || !iso(target.importedAt) || target.importedAt > evaluationAt || !text(target.readback)
    || !interpretationKeys.every(key => text(survivor.interpretation?.[key]) && survivor.interpretation[key] === target.interpretation?.[key])) throw refuse();

  // Keep the receipt on opaque evidence coordinates. The protected image and actual configuration never enter it.
  const receipt = {
    kind: 'diffdevil.app-current-image-recovery', version: 1,
    sourceDatabaseId: survivor.databaseId, targetDatabaseId: target.databaseId, imageSha256: survivor.imageSha256,
    qualification: survivor.qualification, frontier: survivor.frontier, importReadback: target.readback,
    importedAt: target.importedAt, evaluationAt, phase: 'preparing', heldLinks: null, code: null
  };
  const commit = () => checkpoint(structuredClone(receipt));
  await commit();
  const now = () => evaluationAt;
  try {
    receipt.heldLinks = await new D1CommercialStore(database, { now }).holdCurrentImageLinks(evaluationAt);
    await new D1ManageStore(database, { now }).holdRestoredProConnections();
    const app = new D1AppStore(database, { now });
    await app.expireHistory();
    await app.completeDueOffboarding();
    await new D1AuthorizationStore(database, { now }).maintain();
    receipt.phase = 'prepared';
    await commit();
    return structuredClone(receipt);
  } catch (error) {
    receipt.phase = 'incomplete';
    receipt.code = 'E_CURRENT_RECOVERY_PREPARATION';
    try { await commit(); } catch { /* The committed preparation prefix still requires isolation. */ }
    throw Object.assign(new Error('Current image preparation is incomplete. Keep the target isolated.'), { code: receipt.code, cause: error });
  }
}
