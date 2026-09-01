export function viirsIsValid(value) {
  return (
    value === 15 ||
    value === 16 ||
    value === 17 ||
    value === 99 ||
    (value >= 100 && value <= 200)
  )
}

export function viirsIsFlood(value) {
  return value === 15 || (value > 100 && value <= 200)
}

export function viirsFraction(value) {
  return value > 100 && value <= 200 ? (value - 100) / 100 : 0
}

export function createMetricAccumulator(cellAreaKm2) {
  const counts = {
    total: 0,
    sienaFlood: 0,
    sienaComparableFlood: 0,
    viirsUnknownFraction: 0,
    viirsFractionSum: 0,
    coObserved: 0,
    intersection: 0,
    union: 0,
  }

  return {
    add({ sienaInside, sienaValue, viirsInside, viirsValue }) {
      counts.total += 1
      const sienaFlood = sienaInside && sienaValue === 3
      const opticalValid = viirsInside && viirsIsValid(viirsValue)
      const opticalFlood = opticalValid && viirsIsFlood(viirsValue)
      if (sienaFlood) counts.sienaFlood += 1
      if (opticalFlood) {
        if (viirsValue === 15) counts.viirsUnknownFraction += 1
        counts.viirsFractionSum += viirsFraction(viirsValue)
      }
      if (!sienaInside || !opticalValid) return
      counts.coObserved += 1
      if (sienaFlood) counts.sienaComparableFlood += 1
      if (sienaFlood && opticalFlood) counts.intersection += 1
      if (sienaFlood || opticalFlood) counts.union += 1
    },
    summarize() {
      return {
        aoiAreaKm2: counts.total * cellAreaKm2,
        sienaDetectedAreaKm2: counts.sienaFlood * cellAreaKm2,
        sienaComparableDetectedAreaKm2:
          counts.sienaComparableFlood * cellAreaKm2,
        viirsFractionalAreaKm2: counts.viirsFractionSum * cellAreaKm2,
        viirsDetectedAreaUnknownFractionKm2:
          counts.viirsUnknownFraction * cellAreaKm2,
        coObservedAreaKm2: counts.coObserved * cellAreaKm2,
        sharedDetectedAreaKm2: counts.intersection * cellAreaKm2,
        unionDetectedAreaKm2: counts.union * cellAreaKm2,
        floodDetectionOverlapPercent:
          counts.union > 0 ? (counts.intersection / counts.union) * 100 : null,
        coObservedCoveragePercent:
          counts.total > 0 ? (counts.coObserved / counts.total) * 100 : 0,
      }
    },
  }
}
