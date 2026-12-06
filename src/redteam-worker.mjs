import { parentPort, workerData } from 'node:worker_threads';
import { runRedTeam } from './engine.mjs';

const report = runRedTeam(workerData.state, workerData.attacks, {
  complianceOnly: Boolean(workerData.complianceOnly)
});
parentPort.postMessage(report);
