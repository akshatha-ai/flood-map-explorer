# SIENA research integration

The Central Valley pilot imports unchanged SIENA code at commit
`2efb16c7149b022608578429275e311c6cda7764`. It does not invoke the flood detector
and keeps research utilities separate from the daily website ingestion pipeline. Separate review fixes guard complete VIIRS inventories and refresh stale interrupted-run downloads.

## Actual processing

- `utils.cropfile` crops raw SAR and reference-water inputs on their native grid.
- `utils.mergelist` assembles those crops before a padded read feeds the existing
  GDAL weighted-average estimator. The current pilot has one scene, so merging
  is a pass-through; adjacent tiles, overlap priority and missing gaps are tested
  separately. Input lists must contain spatial pieces from the same acquisition.
  Different observation times must not be combined silently.
- `ancillarydata_merge.getLCC` discovers WorldCover **2020 v100** tiles. SIENA's
  crop, merge and `reproject_clip_direct` functions then supply one nearest
  cell-center land-cover category per native VIIRS cell. Range reads avoid a
  full global-tile download. This deliberately uses the pinned SIENA product
  version, replacing the earlier small 2021 land-cover sample.
- `pairs.csv` includes `worldcover_2020_cell_center_class`; `result.json` includes
  descriptive per-class differences, source URLs, cropped-input checksums and
  the cached ancillary-index checksum. These are contextual groupings, not
  dominant area classes, validation labels or confidence estimates. Class 0 is
  missing context. Land cover does not change the eligibility mask.

Cropping snaps outward to native pixel boundaries before applying the upstream
geometry mask. The padded read retains missing support outside scene edges.
Mosaics require a common CRS, resolution, grid alignment and explicit nodata;
SIENA's first-valid-source priority handles overlaps. Fraction estimation keeps
`Resampling.average`; nearest-neighbor is used only for categorical context.
This remains a numerical area-weighting approximation, not exact geodesic overlap.

## Reproduce and test

Create the environment from `scripts/research-environment.yml` with conda or
micromamba, clone the public SIENA repository and check out the pinned commit.
The notebook embeds the same pilot script and retrieves public input artifacts,
so it does not require access to the private FloodLens repository. The notebook embeds `pairing-inputs.json`; the pilot replays its candidate intervals and verifies the selected source SHA-256 by default. `--refresh-pairing` explicitly performs new discovery. GDAL Python
bindings are required for the upstream ancillary discovery module.

```sh
python scripts/central-valley-pilot.py --siena /path/to/SIENA --archive /path/to/2026-01-14.zip
SIENA_CHECKOUT=/path/to/SIENA python -m unittest discover -s scripts/tests -v
```

With the validated input case, all 9,667 eligible CSV rows retain exactly the
same coordinates, coverage and water fractions as before this integration.
WorldCover context is available for all 10,609 complete VIIRS cells. After adjacent-day matching, January 13 VIIRS is selected and 9,650 cells remain eligible. Possible interval separation is 2.99–6.41 hours; the maximum still fails the illustrative six-hour gate. The original same-date pairing is available with `--same-date-baseline`.

The result distinguishes naive zero-coded differences from a clear-land `[0,0.30]` sensitivity scenario. That interval is an assumption awaiting product-specific clarification, not an observed bound. Lower fraction codes are not globally rejected. Daily maximum composites and instantaneous SAR remain different observation types.

## Scale-up plan, not yet executed

1. Agree on Central Valley dates and independently timestamped reference labels.
2. Validate area overlap and class semantics, then freeze processing choices.
3. Define an event/date/region manifest, recording source revisions and timing;
   group whole events into development and held-out sets.
4. Measure runtime, peak RAM and I/O on representative jobs before choosing
   concurrency and requesting an HPC allocation. Cache static ancillary crops
   with verified provenance and retain per-job logs. Build resumable batch
   execution only after the cohort format is agreed.
5. Expand to contrasting regions and evaluate timing, spatial-support and
   land-cover sensitivity. Independent events, not neighboring pixels, are the
   main replication unit. Assess errors only where independent labels exist.

Ask Henry which UMD system he uses and whether sponsored collaborator access
is appropriate. No HPC account or allocation has been obtained, and no large
multi-event experiment has been run.
