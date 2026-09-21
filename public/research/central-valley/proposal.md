# FloodLens: when is a SAR–VIIRS flood comparison interpretable?

Draft for discussion with Qing (Henry) Yang · September 20, 2026 · Akshatha Arunkumar

[Typeset proposal (PDF)](proposal.pdf) · [LaTeX source](proposal.tex)

## Question and contribution to test

Can explicit rules for spatial support, water definitions and acquisition timing reduce misleading SAR–VIIRS comparisons while retaining useful coverage? The proposed contribution is a reproducible comparison protocol and a measured error-versus-coverage tradeoff. Neither the viewer nor a simple Central Valley product comparison is a novelty claim: Henry's 2026 SIENA paper already reports a 23-date Central Valley evaluation. A broader literature check is still needed before claiming originality.

## Small starting experiment

Start with a fixed Central Valley AOI, [-121.80, 38.50, -121.45, 38.85], and a short, jointly selected sequence of wet and dry dates. The implemented January 14 feasibility example uses one raw SIENA acquisition (02:08:01–02:08:26 UTC) and the NOAA VIIRS one-day composite (19:54:54–22:49:51 UTC). It exercises SIENA's crop, merge and nearest-neighbor reprojection helpers, and reads a small ESA WorldCover sample through the ancillary tile index used by SIENA. No detector is run, and land cover is context rather than truth.

On 10,609 complete native VIIRS cells, 9,667 (91.1%) pass the pilot's spatial/observability mask. SIENA binary water is aggregated onto that grid; VIIRS is not upsampled to manufacture independent 30 m observations. Require at least 99% valid SAR support, exclude cells with more than 1% SIENA reference water, and exclude VIIRS cloud/ice/shadow, unknown fractions and normal-water classes. The GDAL weighted-average implementation is a numerical feasibility prototype, not exact geodesic polygon intersection. The paper experiment should replace or validate it against exact area overlap, including scene edges and grid shifts.

The SAR acquisition ends 17.77 hours before the VIIRS interval starts. An illustrative six-hour temporal gate therefore withholds a headline agreement score. This threshold is a testable choice, not a calibrated confidence probability. Diagnostic per-cell differences are exported for auditing; they are neither accuracy estimates nor evidence that either product is correct. Pixel-level VIIRS contributing times and calibrated quality products are unavailable.

## Experiment after the pilot

Compare (1) naive date-matched binary overlap, (2) common valid support and shared water definitions, (3) native-footprint aggregation, and (4) the same method with prespecified timing/observability exclusion rules. Evaluate at matched retained coverage. Include sensitivity to timing thresholds, reference-water masks, geolocation shifts and the weighted-average approximation. Freeze thresholds before held-out evaluation and keep whole events together; neighboring pixels are not independent samples.

With independent, time-stamped aerial or manually reviewed optical reference labels, measure flood-area error and classification error versus retained cells and event-days. Use event or spatial-block uncertainty intervals. Without those labels, report only inter-product agreement, coverage and timing sensitivity. Extend to Yukon, Lower Mississippi and South Florida only after the Central Valley workflow and reference labels are reviewed. Do not describe the small feasibility example as general validation or a completed paper result.

## Questions for Henry

1. Your message describes classified flood as 2, while the supplied RGB rasters and current `quick_look.py` use 3. Is this a raw/classified/version distinction, and can we cite a stable class specification?
2. Which Central Valley dates/AOI and independent reference labels would best extend your existing 23-date study without duplicating it? Should the primary target be open water or inundation relative to a shared reference mask?
3. Can VIIRS provide contributing-pixel times or compositing details, even if no separate uncertainty product exists? Is the conservative interval-based timing treatment appropriate meanwhile?
4. Does the timing/support evaluation look like a useful publication direction, and which venue/collaborators would you recommend? I can refine this into a full proposal with your feedback.

## References and reproducibility

- Yang, Q. (2026). *Operational SAR flood mapping as a full-stack systems problem: an AI-enabled perspective.* Frontiers in Water 8, 1871753. https://doi.org/10.3389/frwa.2026.1871753
- Li, S., et al. (2018). *Automatic near real-time flood detection using Suomi-NPP/VIIRS data.* Remote Sensing of Environment 204, 672–689. https://doi.org/10.1016/j.rse.2017.09.032
- SIENA utilities: https://github.com/QingYang6/SIENA/tree/2efb16c7149b022608578429275e311c6cda7764
- `central-valley.ipynb` reproduces the pilot using public, checksum-verified inputs and pinned SIENA utilities. `result.json` records source checksums, acquisition intervals, method limits and utility checks; `pairs.csv` contains the spatially eligible cells. Notebook cells were executed through the equivalent local Python workflow, not in a hosted Colab session.
- The September 17 FloodLens publication plan contains the prior competitive/literature review. This proposal narrows that plan using Henry's September 20 guidance; it does not establish uniqueness.
