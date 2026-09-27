# Generative AI, vision models and graphs: research options for FloodLens

Literature review and proposed experiments · September 20, 2026

Status: supporting literature-review notes. The consolidated [Overleaf proposal](https://www.overleaf.com/project/6ab09dfa3f5209a708aee66a), especially Section 8, is the working source of truth; these notes are not a separate proposal. The research options are proposed, not completed experiments. No models were trained for this review. The current website displays observations; generated imagery must never silently become an observed flood layer.

## Recommendation

The strongest continuation is to test **whether generative completion creates misleading confidence when flood observations are missing or separated in time**, and whether a policy that explicitly uses provenance, acquisition intervals and valid spatial support improves decisions on unseen events. A pretrained Earth-observation model provides the experiment; training a new foundation model is unnecessary.

A second credible direction is **evidence-grounded flood reporting**: measure whether an LLM or vision-language model can distinguish supported conclusions from claims that the available observations cannot justify. FloodLens already exposes unusually useful test cases involving composites, clouds, native resolution, reporting floors and revisions. This needs a benchmark and expert evaluation, not just a chatbot.

A hydrologically structured GNN is a conditional extension. First establish that terrain-connected context improves a meaningful target beyond trees with neighborhood features and simpler spatial models. Ground-level vision is a separate data-dependent opportunity. Combining all four directions would weaken the initial study.

## What the literature changes

Several attractive broad claims are already occupied:

- Generative multimodal Earth observation and generated auxiliary inputs for flood mapping: TerraMind and subsequent flood studies.
- Missing modalities, geographic transfer and flood uncertainty: already studied together in a 2026 TerraMind thesis.
- Flood-specific uncertainty, abstention and conformal methods: existing IGARSS and TGRS work.
- Vision-language disaster interpretation and automated reports: DisasterM3, MONITRS and DisasTeller.
- GNN flood simulation and physical plausibility checks: mSWE-GNN and its 2026 extension.
- Ground-level VLM observations combined with spatial inference: BayFlood.

Therefore, using an LLM, GNN, SHAP or conformal method alone is not the contribution. A candidate contribution is a carefully defined failure mode, an independently labeled evaluation, and evidence that a particular intervention improves performance over strong simpler alternatives. This review narrows the search; it does not establish priority or publication acceptance.

## Reading ledger

The review screened recent primary literature across generative Earth observation, flood segmentation, uncertainty, disaster VLMs and hydraulic graphs. Relevant methods/evaluation sections were read for the closest accessible works. Abstract-only and version limitations are identified below. This is a focused review, not an exhaustive systematic review or independent reproduction. No cross-paper performance ranking is made because datasets and targets differ.

1. **TerraMind: Large-Scale Generative Multimodality for Earth Observation.** ICCV 2025, peer reviewed. [Conference paper](https://www.openaccess.thecvf.com/content/ICCV2025/papers/Jakubik_TerraMind_Large-Scale_Generative_Multimodality_for_Earth_Observation_ICCV_2025_paper.pdf), [accessible preprint](https://arxiv.org/html/2504.11171v1), [official implementation](https://github.com/IBM/terramind). Relevant preprint methods/results and official configurations reviewed. Thinking-in-Modalities generates auxiliary representations, including land cover, for downstream tasks. Flood mapping already appears in its evaluation. The implementation includes flood fine-tuning and generated-land-cover configurations. Implication: use it as an experimental backbone; do not claim that generative multimodal flood mapping is new. Details of the preprint and final version may differ.

2. **FloodsNet/TerraMind flood-mapping study, Tulbure and colleagues.** Late-2025 preprint. [Paper](https://arxiv.org/abs/2512.02055). Methods, splits, computing setup and confidence discussion reviewed. FloodsNet contains 85 events, but the reported experiments exclude its UNOSAT subset. Event-level splitting is valuable; an overlapping Sen1Floods11 evaluation subset is not independent cross-dataset evidence. The paper describes overconfident raw softmax outputs; its temperature illustration is not learned calibration. Both strong U-Net comparisons and model-size tradeoffs matter for our design.

3. **GEOID-Flood.** August 2026 preprint. [Paper](https://arxiv.org/html/2608.02315v1), [official repository](https://github.com/links-ads/geoid-flood). Dataset construction and evaluation sections reviewed. It contains 219 events across 65 countries, with pre/post Sentinel-1, pre-event Sentinel-2 composites and DEM context. Optical context must not be mistaken for a simultaneous flood observation. Its quality filtering removes several difficult missing-data cases. CEMS-derived labels may share SAR evidence with model inputs. Useful for event generalization, subject to label-provenance and data-access checks.

4. **AI-Based Flood Detection Using TerraMind and Sentinel Data, Ayesha Tariq.** February 2026 master's thesis, not a journal article. [Institutional full text](https://run.unl.pt/bitstreams/93fa391a-63c6-4193-a380-c7b3f33e36ba/download). Relevant methods, missing-modality treatment and South Sudan transfer discussion reviewed. It combines TerraMind, Thinking-in-Modalities, uncertainty outputs and geographic transfer. This is particularly close prior work. Our study would need a more specific intervention and broader evaluation than merely adding missing-input or held-out-region tests.

5. **ZeroFlood.** October 2025 preprint. [Paper](https://arxiv.org/html/2510.23364v1). Relevant methods reviewed. Explores foundation-model representations and Thinking-in-Modalities with labels derived from modeled flood hazard. The target is not equivalent to time-stamped observed event inundation. Learn from the modeling design, but do not compare its headline metrics directly with SIENA–VIIRS agreement or independent event-mapping accuracy.

6. **Cloud completion for flood mapping using a masked diffusion transformer, Bhattarai and colleagues.** June 2026 preprint. [Paper](https://arxiv.org/html/2606.02310v1). Relevant methods and evaluation reviewed. Uses Sentinel-2 and elevation information, evaluating reconstruction and downstream segmentation on a small multi-event dataset. This establishes that diffusion-based cloud completion for floods already exists. A plausible reconstruction, high structural similarity or low variation across generated samples does not independently establish what was under a real cloud.

7. **mSWE-GNN, Bentivoglio and colleagues.** NHESS 2025, peer reviewed. [Paper](https://nhess.copernicus.org/articles/25/335/2025/), [code](https://github.com/RBTV1/mSWE-GNN), [data](https://doi.org/10.5281/zenodo.13326595). Methods and limitations reviewed. A multiscale graph represents a hydraulic mesh and predicts water depth and unit discharge using simulation data. It motivates physically structured graphs but solves a different problem from comparing classified satellite rasters. Depth, boundary conditions and simulation supervision cannot be inferred from the FloodLens products alone.

8. **Probabilistic flood-hazard assessment with a GNN hydraulic surrogate.** NHESS 2026, peer reviewed. [Paper](https://nhess.copernicus.org/articles/26/2089/2026/). Selected methods/results reviewed. Extends mSWE-GNN to many dike-breach scenarios and checks physical plausibility, including mass balance. This suggests auditing model outputs against domain constraints. A plausible mass balance is not a guarantee of accurate local depth or flood extent; the paper's simulation setting is not a plug-in replacement for our observation workflow.

9. **DisasterM3.** NeurIPS 2025 Datasets and Benchmarks, peer reviewed. [Proceedings](https://papers.nips.cc/paper_files/paper/2025/hash/ec80d18205e39d42a27192d5f3ddd688-Abstract-Datasets_and_Benchmarks_Track.html), [code](https://github.com/Junjue-Wang/DisasterM3). Relevant full-paper methods, evaluations and limitations reviewed. Evaluates multimodal disaster interpretation, including transfer and prompt sensitivity. It rules out a generic claim that disaster VLM benchmarking is new. Its imagery and tasks differ substantially from coarse VIIRS fractions and uncertain acquisition intervals.

10. **MONITRS.** NeurIPS 2025 Datasets and Benchmarks, according to the authors' project page. [Project](https://www.cs.cornell.edu/~revankar/monitrs), [preprint](https://arxiv.org/html/2507.16228v1). Relevant data-construction and evaluation sections reviewed. Combines satellite time series with disaster information and temporal question answering. News-derived descriptions provide useful supervision, but our inference is that they should not automatically be treated as direct visual verification of every claim. Temporal VQA already exists; our proposed benchmark needs finer evidence and abstention criteria.

11. **DisasTeller.** Nature Communications 2026. [Published article](https://www.nature.com/articles/s41467-025-68216-z), [official repository](https://github.com/zche3016/DisasTeller), [earlier preprint](https://arxiv.org/pdf/2411.01511). Repository and the earlier preprint's methods/evaluation reviewed; the full final publisher text was not accessible. The earlier version uses tools and language models for disaster assessment/reporting and discusses evaluation and hallucination risk. Do not assume every 2024 experimental detail is unchanged in the journal article. Automated reports alone are not novel.

12. **DDFAV / RSPOPE remote-sensing VLM hallucination work.** Remote Sensing 2025, peer reviewed. [Publisher](https://www.mdpi.com/2072-4292/17/4/719). Publisher abstract and indexed methods excerpts reviewed; later full-page access was rate-limited. Supports treating hallucination as a measurable remote-sensing failure mode rather than only assessing fluent answers. Our evaluation would additionally require explicit temporal, resolution and source-dependence claims. Detailed comparison awaits unrestricted full-text review.

13. **BayFlood.** Nature Communications, July 2026, peer reviewed. [Paper](https://www.nature.com/articles/s41467-026-75938-1). Relevant methods reviewed. Combines VLM interpretation of ground-level imagery with Bayesian spatial inference and human annotation. This is a useful example of AI adding a genuinely different observation source. Camera sampling, classifier error and visibility conditions remain important. Availability of the authors' commercial imagery does not establish that we can acquire or reuse it.

14. **Conformal Fusion Under Missing Modalities.** August 2026 preprint. [Paper](https://arxiv.org/html/2608.07183v1). Methods and assumptions reviewed. Studies modality-dependent fusion and calibration on non-EO benchmarks. It offers a methodological comparator, not evidence of flood performance. Its assumptions matter: calibration within a missingness pattern under exchangeability does not establish guaranteed coverage on arbitrary unseen flood regions or correlated pixels.

15. **Uncertainty-Aware Flood Segmentation from Sentinel-2 Observations with Conformal Prediction, Konidakis and colleagues.** IGARSS 2025. [Institutional publication page](https://spl.ics.forth.gr/titan/publications/uncertainty-aware-flood-segmentation.html), [DOI](https://doi.org/10.1109/IGARSS55030.2025.11242848). Abstract and venue record reviewed, not full methods. Applies conformal approaches to flood segmentation. Must be read in full before defining a conformal flood-mapping novelty claim.

16. **Quantifying and Communicating Uncertainty in SAR-Based Flood Mapping via Density-Aware Neural Networks and Conformal Risk Control, Li, Matgen and Chini.** IEEE TGRS 2026. [Institutional abstract](https://researchportal.list.lu/publications/detail/quantifying-and-communicating-uncertainty-in-sar-based-flood-mapping-via-density-aware-neural-networks-and-conformal-risk-control), [DOI](https://doi.org/10.1109/TGRS.2026.3661208). Abstract only. Explicitly combines out-of-distribution handling, abstention and conformal risk control. This is a priority full-text comparison before claiming that our acceptance policy is novel. The potential distinction is operational provenance, compositing and generated-evidence dependence, not abstention itself.

## Direction A: when does generative completion hurt flood decisions?

**Proposed question.** Can a policy informed by observed/generated provenance, acquisition intervals and valid support reduce confident flood errors at a fixed retained coverage on unseen events?

**Why a generative model belongs here.** It creates the condition being tested: replacing unavailable information with a conditional prediction. An optical-looking image generated from SAR is not a second independent observation. Agreement between the two can reflect shared input errors. This is a hypothesis to test, not a finding from our data.

**Minimal experiment.** Start with publicly obtainable, event-separated Sentinel datasets and raw calibrated inputs appropriate to a pretrained TerraMind model. The currently downloaded SIENA/VIIRS classifications are not substitutes for raw Sentinel radar/optical bands. Generated land cover using an existing Thinking-in-Modalities configuration is a smaller first step than training an optical diffusion model.

Compare an observation-only U-Net or suitable backbone, the same multimodal backbone with explicit masks/modality dropout, Thinking-in-Modalities, and that model with a separately calibrated acceptance policy. Include current fixed timing/support rules and simple risk models. Keep the training cohort, available inputs and tuning budget comparable. Separate gains from pretrained representation, fusion, generation and selective rejection through ablations.

Test whole-modality removal, spatial cloud masks, genuinely older observations, and plausible alignment/resolution changes. Evaluate natural missingness separately from artificial masking. Use actual dated images for age experiments; changing a timestamp on identical pixels only tests metadata sensitivity. Artificially hidden clear observations enable controlled reconstruction tests but do not perfectly represent storm-cloud conditions.

**Outcomes.** Report event-level flood omission, false alarms, area error and segmentation quality; calibration and high-confidence false-dry predictions; and risk-versus-retained-coverage at matched coverage. Include coverage by region and land cover so rejecting difficult populations is visible. Use independent, time-matched labels where possible and stratify labels sharing satellite evidence with the inputs. CEMS labels are useful but not automatically independent truth.

Split entire events, with separate training, tuning/calibration and final test sets. Add region holdout when enough independent regions exist. Estimate uncertainty by event, not by pretending nearby pixels are independent. Empirical performance under shift must not be presented as an unconditional conformal guarantee.

**Go/no-go.** Proceed if there is adequate independent-event coverage, accessible raw inputs and a reproducible failure or benefit not already resolved by the closest studies. Prefer the simpler model if generation adds no useful accuracy/coverage gain. A credible negative result needs sufficiently broad evidence; one case of a bad generated image is not enough.

## Direction B: can a model write only what the evidence supports?

**Proposed question.** Does structured evidence plus claim verification reduce unsupported flood conclusions compared with templates, ordinary RAG and screenshot-based VLM interpretation, while retaining useful answers?

The model would receive computed facts with source identifiers: native-grid fractions, validity masks, acquisition intervals, composite semantics, source versions and observed/generated status. Deterministic code computes areas and timing. The language model helps interpret a question and express a supported answer. It must not infer water depth, parcel-level safety or causal attribution from colored flood pixels.

Build a reviewed test set with questions such as whether flooding expanded across incompatible acquisition intervals, whether a cloud-covered cell is dry, whether a VIIRS cell resolves a particular property, and whether generated optical imagery independently confirms its source SAR. Include answerable cases to prevent an always-abstain system from appearing successful. Annotate atomic claims as supported, contradicted or insufficiently evidenced, with exact source references.

Compare deterministic templates, a VLM using map screenshots, a text LLM receiving structured facts, document RAG, and a tool-assisted system with claim checks. Use the same language model where possible to isolate architecture changes. Source documentation can be retrieved; numerical calculations and provenance should be explicit tool results.

Measure unsupported-claim rate, citation entailment, numerical/temporal/resolution errors, correct abstention, answer coverage and omitted supported facts. Use blinded human review with double annotation and adjudication; an LLM judge is secondary. Hold out events, test paraphrases/source order, freeze model versions and repeat stochastic runs. Preserve retrieval timestamps and input snapshots.

**Go/no-go.** If templates meet the task equally well, retain templates. A publication would need a reusable benchmark and demonstrated benefit or systematic failure analysis. It should not be framed as the first flood assistant, disaster report generator or hallucination detector. Keep this as a separate study unless it serves a tightly scoped evaluation of Direction A's generated evidence.

## Direction C: hydrologic context through a graph

**Proposed question.** Does drainage/floodplain connectivity improve error-risk estimation or expert-review prioritization beyond local and ordinary spatial context?

Candidate nodes are native VIIRS footprints, terrain units or river reaches. Candidate edges encode independently derived drainage and floodplain relationships; edge construction and scale must be justified. Use terrain barriers and observation timing only where their data support the intended relationship. Euclidean adjacency is a useful baseline, not sufficient evidence that a graph captures hydrology.

First compare a boosted tree with local and neighborhood features, a simple spatial regularizer and a spatial neural baseline. Then compare a small GNN with the same input information. Ablate no edges, shuffled edges, Euclidean edges and drainage edges. Hold out whole basins/events and keep test labels out of graph construction, training and tuning. State whether inference uses any unlabeled test-region structure.

A DEM drainage graph can be misleading in urban, coastal, backwater, leveed and pluvial flooding. Evaluate these strata explicitly. Conservation penalties require appropriate physical state variables and boundary conditions; classified water rasters alone cannot support a claim of mass conservation.

**Go/no-go.** Add a GNN only after residual errors show useful spatial structure and multiple basins have suitable labels. A hydraulic surrogate is a different research project requiring simulations, depth/discharge targets and boundary conditions. Henry's HPC could support that later, but available hardware is not a reason to choose the target.

## Direction D: independent ground-level vision

BayFlood suggests using camera imagery as additional evidence when satellites are absent or ambiguous. A narrowly useful question is whether time- and location-matched, human-checked ground observations improve review of satellite-abstained areas. First establish lawful dataset access, geographic coverage, usable timestamps and annotation feasibility.

Ground photographs observe a viewpoint, not an entire VIIRS footprint. No photograph does not mean dry land, and camera routes introduce sampling bias. Evaluate spatial/temporal matching and visibility. This direction is potentially valuable but involves a new data-collection effort and already has close prior work.

## Sharpen the existing proposal before adding architecture

When both SAR and VIIRS fractions are available, their difference is directly calculable. A learned prediction of that difference is useful only for a clearly specified task: forecasting a future mismatch before one product arrives, studying association, or selecting review cases when direct calculation is unavailable. Document an input-availability cutoff to prevent leakage. A model that simply approximates a known difference does not improve the measurement.

For an actionable reliability target, independently labeled error risk or expert-review yield is stronger. Product disagreement alone cannot establish which product is wrong. SHAP explains the fitted predictor, not hydrologic causation or the internal decisions of SIENA and VIIRS.

Preserve the current native-footprint aggregation, water-definition sensitivity, fraction-reporting-floor checks and acquisition-interval treatment. Learned uncertainty cannot fix a mismatched target definition. A daily maximum composite and an instantaneous SAR pass measure different things even if a network assigns high confidence.

## Practical sequence and resource gates

1. **Finish the scientific target and data audit.** Confirm reference labels, raw imagery access, event independence, licensing and the closest full papers with Henry. Choose one primary question. Existing public datasets can establish feasibility, but no single-scene pilot establishes transfer.
2. **Create a frozen research manifest.** Record acquisitions, retrieval dates, revisions, checksums, missingness, labels and their provenance. The website's rolling seven-day window is not a research archive. Historical as-of revision states cannot be reconstructed unless a source preserved them; collect them prospectively where necessary.
3. **Run a small controlled model pilot.** Use pretrained weights and modest adapters or frozen features where appropriate. Measure GPU memory, runtime, storage and label effort before promising a schedule. Test reproducibility before scaling.
4. **Scale only after a signal.** Multiple held-out events, independent regions, several seeds and event-level intervals matter more than a large count of adjacent pixels. HPC is useful for preprocessing, feature caching and repeated model runs. Access and resource needs remain unconfirmed.
5. **Select the proposal scope.** Prefer Direction A as a direct extension of the comparison study. Treat B as a possible subsequent benchmark or a narrowly scoped companion. Make C conditional and D contingent on data access. A simple baseline winning remains informative.

## Candidate paragraph for the next proposal revision

> We will investigate whether generative multimodal flood models become overconfident when observations are missing, temporally mismatched, or replaced by generated representations. Using pretrained models and event-separated reference data, we will compare observation-only inference, explicit missing-modality training and generative completion. We will test whether retaining source provenance, acquisition intervals and native spatial support improves the error-versus-coverage tradeoff beyond existing fixed rules and calibrated uncertainty baselines. Generated representations will remain distinguishable from independent measurements. The contribution to test is a reproducible evaluation and a useful acceptance policy under realistic observation gaps, rather than a new foundation model or an assumed improvement from generation.

The candidate ideas above have been consolidated into the Overleaf proposal as Research Extensions 1–4. Use that document for subsequent scope decisions; retain this review as supporting reading notes.
