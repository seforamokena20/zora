import { parentPort, workerData } from 'node:worker_threads';
import { runExploratoryLocationShift, type ExploratoryComparisonInput } from '@zora/domain';

if (!parentPort) throw new Error('Worker parent port is unavailable.');
parentPort.postMessage(runExploratoryLocationShift(workerData as ExploratoryComparisonInput));
