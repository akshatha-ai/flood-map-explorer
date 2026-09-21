# FloodLens: competitive review and a testable publication direction

**Historical September 17 snapshot.** Daily operation, seven-day retention and the Central Valley pilot were added on September 20. See `../national-day-operations.md` and `../../public/research/central-valley/proposal.md` for the current implementation and narrower proposal.

Review date: 17 September 2026. This is a focused literature review, not a systematic review or a claim of established novelty. The software is an implementation; the research hypotheses below have not been validated.

## Recommendation

Study **when SAR–VIIRS comparisons are scientifically interpretable**, rather than presenting the viewer itself as the main research contribution. A working title is *When flood maps disagree: observation-aware comparison of asynchronous SAR and optical products*. The contribution would be a reproducible benchmark, an explicit rule for withholding unsupported comparisons, and an evaluation of the accuracy-versus-coverage tradeoff against independent reference observations.

A useful question: can a quality and timing policy reduce misleading flood agreement/disagreement conclusions while retaining useful spatial and temporal coverage? It must outperform straightforward masking and time-matching baselines on held-out events. If it does not, report that result and the dataset's usefulness; do not claim a new superior method.

## Closest existing systems

- **NASA LANCE FLOOD** already offers temporal/global viewing and comparisons with NOAA-GMU VIIRS and OPERA optical surface-water products. It separates basic and advanced interfaces and warns about cloud-shadow contamination. Therefore, paired maps, date navigation, and several products in one viewer are existing capabilities. NASA's own VCDWD product is approximately 250 m; it is not the NOAA/JPSS 375 m VFM product used here. [Official viewer and product overview](https://lance.modaps.eosdis.nasa.gov/flood/).
- **Copernicus Global Flood Monitoring** already supplies flood results, likelihood, reference-water information, exclusion areas, and advisory flags. Quality-aware presentation is established; FloodLens must evaluate a specific cross-product policy. [Wagner et al., RSE 333, 2026; online November 2025, full methods and discussion reviewed](https://elib.dlr.de/218412/1/1-s2.0-S0034425725005127-main.pdf).
- **NASA OPERA DSWx-S1** supplies 30 m water classifications and confidence layers, with a documented 6–12 day revisit. It is a useful additional baseline, not automatically independent ground truth: it also uses Sentinel-1. Its target is surface water, which must be reconciled with a flood-relative-to-reference-water target. [Official product specification](https://podaac.jpl.nasa.gov/dataset/OPERA_L3_DSWX-S1_V1).
- **FloodTrace**, Henry's suggested reference, was inspected in the built-in browser. Its SAR interface shows a date calendar (September 17 selected), pre-event-water/flood/scene-coverage legends, and a viewport-dependent scene count with a prompt to zoom before loading. This is a useful example of a focused map interface. The displayed date is not independent proof of source freshness, and no accuracy or latency benchmark was performed. [Reference site](https://flood-trace.vercel.app/).

## Recent papers and what they change

1. **Wagner et al. — The fully-automatic Sentinel-1 Global Flood Monitoring service: Scientific challenges and future directions.** Peer-reviewed, RSE 333 (2026), DOI dated 2025. Its discussion identifies imperfect references, geolocation, non-flood cases and coverage gaps as validation challenges. These support the study design; uncertainty and missingness are not newly discovered issues. [Full paper](https://elib.dlr.de/218412/1/1-s2.0-S0034425725005127-main.pdf).
2. **Ma et al. — High-Resolution Flood Mapping With Sentinel-1 and Sentinel-2 via Misalignment-Robust Cross-Sensor Learning and Generative Despeckling.** June 29, 2026 preprint; data, evaluation, ablations, and discussion reviewed. It studies cross-sensor misalignment and label fidelity. A useful caution: its despeckling ablation reports improvement over Enhanced Lee but not a statistically significant overall gain over raw SAR. Avoid adopting a complex model merely because its abstract sounds promising. FloodLens should first test spatial alignment and label quality. [Full preprint](https://arxiv.org/html/2606.30511v1).
3. **Nazir et al. — Continuous Flood Nowcasting in South Asia.** April 29, 2026 preprint; methods and limitations reviewed. It already combines SAR, HLS, MODIS, and VIIRS and supplies an observation mask indicating the contributing sensor tier. “Multi-sensor daily flood maps with provenance” is therefore not a strong novelty claim. Its limitations distinguish coarse fallback resolution and episode-level reference coverage; the proposed experiment should measure those issues directly. [Full preprint](https://arxiv.org/html/2605.10950v1).
4. **Deep Learning for Remote Sensing to Improve Flood Inundation Mapping.** June 2026 preprint; methods/results/conclusion reviewed. It explores masked diffusion and cloud-affected imagery reconstruction. A reconstructed surface is an inference, not an observation of floodwater. This is a possible later prediction baseline with independent validation, not a suitable replacement for visibly reporting missing observations in this viewer. [Full preprint](https://arxiv.org/html/2606.02310v1).

The preprints are current research leads, not established peer-reviewed findings. This review does not establish that no other publication has studied the proposed policy; backward/forward citation screening and a broader reproducible search are still required before making a novelty claim.

## Proposed experiment

### Data and target

- Retain Seattle December 2025 and Yukon June 2026 as exploratory cases. January 14, 2026 CONUS/Alaska is a coverage/compression stress test; a country-wide date is not itself a flood-validation dataset.
- Assemble at least 12–20 independent event windows if reference availability allows, spanning cloud-heavy rain floods, Alaska snow/ice conditions, urban/vegetated terrain, and non-flood controls. This number is a planning target; pilot variance should determine sample size.
- Split by event and region, not random neighboring pixels. Freeze a held-out test set before tuning thresholds; keep all acquisitions of a held-out event together.
- Define inundation relative to a documented permanent/seasonal water reference. Preserve water extent and flood extent as separate targets when class definitions differ.
- Obtain independent, time-stamped aerial/manual optical reference masks with uncertainty labels and inter-annotator review. A river gauge supports timing, not spatial flood ground truth. OPERA/GFM results derived from the same Sentinel-1 pass are comparison products, not independent validation.

### Harmonization

Aggregate valid SAR flood area into each native VIIRS footprint using an area-preserving overlap calculation in an appropriate equal-area CRS. Do not upsample VIIRS into apparently independent 30 m labels. Track the fraction of each footprint actually observed and retain no-data explicitly. Handle overlapping SAR acquisitions separately until a documented temporal rule selects one. Test spatial perturbations representing realistic co-registration uncertainty.

Treat VIIRS as a compositing interval. Where pixel-level contributing times are unavailable, retain a timing-uncertainty flag; do not assign the interval start to every pixel. Evaluate the elapsed time to the interval and the interval width separately. Any “within the interval” result still has uncertain sub-daily timing.

### Baselines and proposed policy

- B0: naive binary comparison, documented as a deliberately weak diagnostic baseline.
- B1: valid common-support mask and consistent permanent-water treatment.
- B2: B1 plus conservative acquisition/composite-interval matching.
- B3: B2 plus spatial footprint aggregation and geolocation sensitivity.
- Proposed policy: B3 plus a prespecified abstention rule informed by common valid area, cloud/ice/shadow, unsupported SAR classes, and time uncertainty. It must produce an explicit reason for every excluded comparison.

Do not tune against test labels. Thresholds are choices to validate, not confidence probabilities. If a learned confidence model is added, calibrate it on a separate validation partition and compare it against these simple rules.

### Evaluation and success criteria

Primary outcome: error of conclusions about flood extent against independent reference, plotted against retained area and retained event-days. Report full risk–coverage curves, exclusion reasons, precision/recall/IoU on eligible support, flood-area bias, and separate missingness rates. Report results for each event and cloud/ice/land-cover stratum. Compare methods at matched retained coverage; better scores achieved only by discarding difficult cases are not sufficient.

Use event-level or spatial-block bootstrap confidence intervals; pixels from one scene are not independent samples. Include sensitivity to reference uncertainty, temporal thresholds, footprint alignment, permanent-water definitions, and lack of pixel-level composite timestamps. Report negative results and failures. A small non-GIS user study could additionally test whether evidence disclosures reduce wrong “dry ground” interpretations, but it would require a separate protocol and any applicable institutional review.

## What is implemented now

- All 68 SAR scenes in the supplied January 14 archive and 22 selected NOAA VIIRS tiles intersecting the CONUS/Alaska study domains.
- Native-grid COGs, class-preserving compression, source checksums, per-class counts, and full-resolution pixel equality checks for all converted files.
- Viewport-only byte-range rendering, bounded zoom-out, named location jumps, and the preserved Seattle/Yukon cases.
- Point lookup at native resolution, separate acquisitions/composite intervals, explicit missing/obscured classes, and downloadable evidence records.
- Configurable ingestion, atomic manifest/catalog publication, source-date checks, rolling 14-day catalog retention plus pinned examples, and pre-publication checks for HTTP byte ranges and CORS.

The current inspector is an auditing tool. It does not implement the full footprint-aggregation experiment, produce a validated uncertainty score, or establish superior accuracy. Those are research deliverables requiring independent labels and further experiments.

## Measured storage and operational boundary

The supplied day contains 436,755,924 bytes of VIIRS source TIFFs, reduced losslessly to 23,433,847 bytes (94.63% reduction). SAR source TIFFs total 40,545,223 bytes; their COGs total 29,214,006 bytes. Together the 90 prepared files occupy 52,647,853 bytes. These counts retain complete intersecting tiles, including neighboring countries/ocean; the domains are not an exact U.S. land mask.

Fourteen days at this day's size would occupy 737,069,942 bytes, about 0.737 GB, **as an illustration only**. This excludes source archives, retained pinned cases, metadata, object-store versions, transfer, processing, and growth from seasonal complexity. One winter day cannot establish an annual storage budget. The catalog retention rule hides old unpinned dates but does not delete storage objects; physical lifecycle cleanup needs a separate policy that protects pinned examples.

Daily operation is not enabled by this implementation. Each day needs a supplied SIENA archive; automatic stable archive discovery/delivery is still needed. The workflow defaults to preparing a reviewable artifact and publishes only when explicitly selected. A successful historical build is not a verified daily service.

## Questions to settle with Henry

1. Can SIENA be delivered through a stable daily index/feed, with an expected release time, version identifier, and redistribution/citation terms?
2. Is the scientific priority flood extent, water extent, latency/coverage, or user interpretation? Which independent reference events and labels can the team provide?
3. Are per-pixel contributing times/quality flags available for the VIIRS composite, and is a formal SIENA class/no-data specification available for all future versions?
4. Would he support a benchmark/policy evaluation with held-out events, and help identify collaborators for reference labeling and hydrological interpretation?

The next decision is the scientific target and reference-data access. A polished viewer is useful infrastructure; a publishable paper needs a falsifiable claim and evidence that distinguishes it from these existing systems.
