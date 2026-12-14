import { parentPort } from 'node:worker_threads';
import { runExploratoryLocationShift } from '../../packages/domain/src/exploratory-location-shift.ts';

if (!parentPort) throw new Error('Spike worker must run inside a worker thread');

const result = runExploratoryLocationShift({
  groupAValues: Array.from({ length: 20 }, (_, index) => index + 1),
  groupBValues: Array.from({ length: 20 }, (_, index) => index + 2),
  samePlatformAndWindow: true,
  hasRequiredDenominator: true,
  hasValidObservationDates: true,
  exactNullMaxSumN: 0,
  monteCarloPermutations: 100_000,
  maxPairwiseGrid: 250_000,
  seed: 20261213,
});

parentPort.postMessage({
  computationStatus: result.computationStatus,
  testMode: result.testMode,
  permutationsUsed: result.permutationsUsed,
  pValueExploratory: result.pValueExploratory,
});
