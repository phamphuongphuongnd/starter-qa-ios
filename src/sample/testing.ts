/** Jest: the sample loaded into fake deps (temp pictures = small byte arrays). */
import type { TestDeps } from '@/db/services/testing/fakes';

import { loadLargeData } from './large';
import { loadSampleData, type SampleImages } from './load';

export function fakeSampleImages(deps: TestDeps): SampleImages {
  let n = 0;
  return {
    async photo(key) {
      n++;
      return deps.files.temp(`${n}.jpg`, new Uint8Array([0xff, 0xd8, key.charCodeAt(1), n % 256]));
    },
  };
}

export const loadTestSample = (deps: TestDeps) => loadSampleData(deps, fakeSampleImages(deps));
export const loadTestLarge = (deps: TestDeps) => loadLargeData(deps, fakeSampleImages(deps));
