# FloodLens: when is a SAR–VIIRS flood comparison interpretable?

Draft for discussion with Qing (Henry) Yang · September 20, 2026 · Akshatha Arunkumar

[Typeset proposal (PDF)](proposal.pdf) · [LaTeX source](proposal.tex)

## Question and contribution to test

Can explicit rules for spatial support, water definitions and acquisition timing reduce misleading SAR–VIIRS comparisons while retaining useful coverage? The proposed contribution is a reproducible comparison protocol and a measured error-versus-coverage tradeoff. Neither the viewer nor a simple Central Valley product comparison is a novelty claim: Henry's 2026 SIENA paper already reports a 23-date Central Valley evaluation. A broader literature check is still needed before claiming originality.

## Small starting experiment

Start with a fixed Central Valley AOI, [-121.80, 38.50, -121.45, 38.85], and a short, jointly selected sequence of wet and dry dates. The implemented pilot pairs the January 14 raw SIENA acquisition (02:08:01–02:08:26 UTC) with the nearest daily composite among January 13–15. It selects January 13 VIIRS (19:43:58–23:08:46.8 UTC). Selection uses interval distance with deterministic tie-breaking, not observed flood agreement. SIENA's crop and merge utilities now feed the actual comparison inputs. Its `getLCC` ancillary discovery, cropping, merging and nearest-neighbor reprojection supply WorldCover 2020 v100 cell-center context across the native VIIRS grid. No detector is run, and land cover is context rather than truth.

On 10,609 complete native VIIRS cells, 9,650 (91.0%) pass the pilot's spatial/observability mask. SIENA binary water is aggregated onto that grid; VIIRS is not upsampled to manufacture independent 30 m observations. Require at least 99% valid SAR support, exclude cells with more than 1% SIENA reference water, and exclude VIIRS cloud/ice/shadow, unknown fractions and normal-water classes. The GDAL weighted-average implementation is a numerical feasibility prototype, not exact geodesic polygon intersection. The paper experiment should replace or validate it against exact area overlap, including scene edges and grid shifts.

Possible separation across reported intervals is 2.99–6.41 hours. The illustrative six-hour temporal gate uses the maximum and still withholds a headline agreement score. Daily maximum-fraction composites also differ from instantaneous SAR observations. This threshold is a testable choice, not a calibrated confidence probability. Diagnostic per-cell differences are exported for auditing; they are neither accuracy estimates nor evidence that either product is correct. Pixel-level VIIRS contributing times and calibrated quality products are unavailable.

## Experiment after the pilot

Compare (1) naive date-matched binary overlap, (2) common valid support and shared water definitions, (3) native-footprint aggregation, and (4) the same method with prespecified timing/observability exclusion rules. Evaluate at matched retained coverage. Include sensitivity to timing thresholds, reference-water masks, geolocation shifts and the weighted-average approximation. Freeze thresholds before held-out evaluation and keep whole events together; neighboring pixels are not independent samples.

With independent, time-stamped aerial or manually reviewed optical reference labels, measure flood-area error and classification error versus retained cells and event-days. Use event or spatial-block uncertainty intervals. Without those labels, report only inter-product agreement, coverage and timing sensitivity. Extend to Yukon, Lower Mississippi and South Florida only after the Central Valley workflow and reference labels are reviewed. Do not describe the small feasibility example as general validation or a completed paper result.

## Implemented integration and planned scale-up

The research workflow now uses unchanged, pinned SIENA utilities in actual processing, not only standalone checks. Native-grid crops and mosaics feed GDAL weighted-average fraction aggregation, with padded no-data support at scene edges. The current case has one scene, so mosaicking is a pass-through; adjacent-tile, overlap and gap cases are tested separately. Different acquisition times must remain separate.

The CSV includes `worldcover_2020_cell_center_class` and the result file includes descriptive land-cover groupings and ancillary provenance. This is nearest cell-center context, not dominant land cover, current flood truth or a class-area fraction. The 2020 map may differ from 2026 conditions and does not change eligibility. On the original same-date case, utility integration preserved all 9,667 rows exactly. The corrected nearest-composite case retains 9,650 cells; an optional same-date baseline remains available. No detector runs; these research utilities remain separate from website ingestion. Candidate selection replays a frozen manifest by default and checks the selected source hash.

The planned research extends from several agreed Central Valley dates to independent events in contrasting regions. Define an event/date/region manifest and separate whole events into development and held-out sets. Freeze thresholds, validate area-overlap calculations and secure independent labels before accuracy claims. Cohort size should depend on independent events and label availability, not pixel count.

Measure runtime, peak RAM and I/O on representative jobs, then design resumable batch processing and a verified ancillary cache. Ask Henry about suitable UMD resources and sponsored access. No HPC allocation has been obtained and no large multi-event study has been run. GPU need has not been established.

## Fraction-reporting sensitivity

Henry described a 30–100% range; the selected crop contains reported fractions of 31–100%. NOAA's ATBD describes a broader range and daily maximum-fraction compositing. The naive diagnostic treats clear-land classes as zero. A separate sensitivity scenario lets them range from 0 to 30% and measures distance to that interval. This is an assumption, not a verified bound or accuracy result. Lower reported fractions remain supported if encountered. Product-specific semantics need confirmation.

## Planned extension: explainable disagreement models

The UF study *Interpretable deep-learning DRASTIC for statewide nitrate-vulnerability mapping in Florida's surficial aquifer system* combines seven hydrogeologic predictors with CNN/U-Net models and SHAP. Its abstract and the UF research summary motivate using domain knowledge alongside prediction and explanation. This proposal does not claim that their paper lacks regional validation or explanation-stability tests; the full methods need review. Groundwater vulnerability and satellite flood-product disagreement are different targets.

The extension asks: **Can environmental and observation context predict where SAR and VIIRS will disagree on unseen events and regions, and are the model explanations stable enough to interpret?** It is planned, not implemented, and would start only after the paired-data protocol and a multi-event cohort are established.

1. **Define the target before modeling.** Predict the absolute SAR–VIIRS water-fraction difference only on eligible paired observations, after resolving or explicitly varying clear-land fraction semantics. This predicts disagreement, not which product is correct. Missing observations stay missing. A separate error model would require independent, time-matched reference labels.
2. **Start with domain-informed, simple models.** Compare the current fixed rules, a constant predictor, a regularized additive model, and a boosted-tree model. Candidate predictors are timing intervals, valid observation support, land-cover context, and, if available with suitable provenance and resolution, terrain and antecedent rainfall. Exclude the two target fractions and quantities derived from their difference from predictors. Document when every input becomes available. Deep networks are a later option only if independent-event coverage and baseline results justify them.
3. **Evaluate transfer before explanations.** Hold out entire events and, once several regions are represented, an entire region. Tune models, imputers, and thresholds using training events only. Report held-out disagreement MAE and disagreement-versus-retained-coverage curves against fixed rules, including coverage by region and land cover and event-bootstrap intervals. These curves measure cross-product consistency; accuracy-versus-coverage requires independent labels. If transfer fails, report the failure rather than a general reliability score.
4. **Test the explanations.** Use additive effects for the simple model and SHAP for the tree model, with a documented training-only background dataset and treatment of correlated predictors. Across event-bootstrap refits and seeds, report feature-ranking agreement and variation in local attributions on the same held-out cases. Test plausible missing ancillary inputs and acquisition shifts within timing bounds; report prediction degradation and attribution changes. Retrain and evaluate feature-group ablations as a separate check. SHAP attribution describes the fitted model, not hydrologic causation, and is not automatically an explanation of SIENA or VIIRS themselves.
5. **Turn validated results into usable evidence.** A later map view could show observed agreement, missing support, timing limits, and the context associated with predicted disagreement, alongside held-out performance and explanation stability. No learned score enters the daily website until its intended use is supported by validation. Current maps remain observation displays.

A possible publication contribution is a reproducible test of whether learned context improves disagreement prediction and case selection beyond fixed rules across regions, while measuring when explanations change. Adding SHAP alone is not the contribution. The study remains useful if a simple baseline wins or explanations fail to transfer. Novelty and the final scope need a fuller literature review and mentor input.

## Questions for Henry

1. Your message describes classified flood as 2, while the supplied RGB rasters and current `quick_look.py` use 3. Is this a raw/classified/version distinction, and can we cite a stable class specification?
2. Which Central Valley dates/AOI and independent reference labels would best extend your existing 23-date study without duplicating it? Should the primary target be open water or inundation relative to a shared reference mask?
3. Does 30–100% describe a reporting floor, detection threshold or display convention for this product version, and how should clear-land classes below it be interpreted?
4. Can VIIRS provide contributing-pixel times or compositing details, even if no separate uncertainty product exists? Is the conservative interval-based timing treatment appropriate meanwhile?
5. For larger multi-event experiments, which UMD computing system do you use, and would sponsored access be possible for a high-school research collaborator? I can continue locally and measure resource needs first.
6. Would the planned explainable disagreement model strengthen the timing/support study, or should it follow as a separate project? Which venue and collaborators would you recommend?

## References and reproducibility

- Yang, Q. (2026). *Operational SAR flood mapping as a full-stack systems problem: an AI-enabled perspective.* Frontiers in Water 8, 1871753. https://doi.org/10.3389/frwa.2026.1871753
- Li, S., et al. (2018). *Automatic near real-time flood detection using Suomi-NPP/VIIRS data.* Remote Sensing of Environment 204, 672–689. https://doi.org/10.1016/j.rse.2017.09.032
- NOAA (2021). *VIIRS Flood Mapping ATBD*, v1.0, Sections 2.3.2.6–2.3.2.7. https://www.star.nesdis.noaa.gov/jpss/documents/ATBD/ATBD_VIIRS_Flood_Mapping_v1.0.pdf
- *Interpretable deep-learning DRASTIC for statewide nitrate-vulnerability mapping in Florida's surficial aquifer system* (2026). Progress in Disaster Science 31, 100677. https://doi.org/10.1016/j.pdisas.2026.100677 (abstract reviewed). UF research summary: https://blogs.ifas.ufl.edu/swsdept/2026/08/28/groundwater-vulnerability/
- SIENA utilities: https://github.com/QingYang6/SIENA/tree/2efb16c7149b022608578429275e311c6cda7764
- `central-valley.ipynb` reproduces the pilot using public, checksum-verified inputs and pinned SIENA utilities. `result.json` records source checksums, acquisition intervals, method limits and the integrated processing path; `pairs.csv` contains the spatially eligible cells and land-cover context. Notebook cells were executed through the equivalent local Python workflow, not in a hosted Colab session.
- The September 17 FloodLens publication plan contains the prior competitive/literature review. This proposal narrows that plan using Henry's September 20 guidance; it does not establish uniqueness.
