import { useEffect, useState } from 'react';
import { ProgrammePackage } from '../types';

// BATCH 116: loads the facility's fee packages wherever a student's fee is
// shown, so a package edit reaches every portal at once. A failed or empty
// load resolves to no packages; the fee math then falls back to the plain
// sum of the student's programme fees.
const cache = new Map<string, ProgrammePackage[]>();

export const useProgrammePackages = (centreId?: string | null): ProgrammePackage[] => {
  const [packages, setPackages] = useState<ProgrammePackage[]>(() => (centreId ? cache.get(centreId) || [] : []));

  useEffect(() => {
    let live = true;
    if (!centreId) {
      setPackages([]);
      return;
    }
    const cached = cache.get(centreId);
    if (cached) setPackages(cached);
    fetch(`/api/public/programme-packages?centreId=${encodeURIComponent(centreId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (live && d && d.ok && Array.isArray(d.packages)) {
          const next = d.packages as ProgrammePackage[];
          cache.set(centreId, next);
          setPackages(next);
        }
      })
      .catch(() => {
        // No packages: the fee falls back to the sum of programme fees.
      });
    return () => {
      live = false;
    };
  }, [centreId]);

  return packages;
};
