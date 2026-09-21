import { useEffect, useMemo, useState } from 'react'

interface LearningCenterProps {
  onClose: () => void
  embedded?: boolean
}

const GLOSSARY = [
  ['Acquisition time', 'The time a satellite sensor collected an observation. A daily product can combine several acquisition times.'],
  ['Basemap', 'The streets, place names, coastlines, and terrain underneath the colored flood layer. It provides context but is not part of the flood detection.'],
  ['Cloud mask', 'A data layer marking pixels where clouds make an optical observation unreliable or impossible.'],
  ['Cloud Optimized GeoTIFF (COG)', 'A GeoTIFF arranged so software can request only the needed parts over the internet. This app uses smaller prepared previews for faster viewing.'],
  ['Daily composite', 'A map assembled from observations collected during a day. It represents a time window, not one instantaneous snapshot.'],
  ['False negative', 'A place that was flooded but the map did not mark as flooded. Trees, buildings, sensor limits, and timing can cause missed detections.'],
  ['False positive', 'A place marked as flooded even though it was not. Terrain shadow, wet soil, permanent water, or classification errors can cause this.'],
  ['Flood extent', 'The mapped footprint of places classified as flooded. It is not the same as flood depth.'],
  ['Floodplain', 'Land near a river or coast that can be covered by water during high-flow or high-water events.'],
  ['Floodwater fraction', 'The estimated percentage of a coarse VIIRS pixel covered by water. A value of 60% does not mean the water is 60% deep.'],
  ['Discharge', 'The volume of water passing a river cross-section per unit time. USGS commonly reports it in cubic feet per second (ft³/s). High discharge can contribute to flooding, but it does not by itself show the inundated footprint.'],
  ['GeoTIFF', 'A raster image file that stores pixel values together with geographic location and map projection information.'],
  ['GDACS', 'The Global Disaster Alert and Coordination System. FloodLens uses its source-linked event feed to discover current floods; a GDACS alert is not a local evacuation order.'],
  ['GFM', 'Copernicus Global Flood Monitoring, a near-real-time worldwide flood product derived from Sentinel-1 radar using an ensemble of three algorithms.'],
  ['Hydrograph', 'A chart showing how a river measurement, such as discharge, changes over time. Satellite acquisition markers help compare river conditions with the times the landscape was observed.'],
  ['Inundation', 'Water covering land that is normally dry. In this app, “flood” and “inundation” describe mapped surface water, not its depth or damage.'],
  ['JPSS', 'Joint Polar Satellite System, the U.S. polar-orbiting satellite program that carries VIIRS instruments.'],
  ['No data', 'A pixel for which the product does not provide a usable classification. It should not be interpreted as dry land.'],
  ['NFHL', 'FEMA’s National Flood Hazard Layer, a regulatory collection of flood-hazard information derived from Flood Insurance Studies. It is a static planning reference, not a live flood map.'],
  ['Normal or pre-event water', 'Water known or observed outside the flood event, such as Puget Sound, lakes, or ordinary river channels. It helps distinguish new water from permanent water.'],
  ['Optical sensor', 'A sensor that observes reflected and emitted light. Like a camera, it can be limited by clouds and darkness. VIIRS is an optical and infrared instrument.'],
  ['Pixel', 'The smallest grid cell in a raster map. One pixel summarizes an area on the ground and may contain a mixture of water, land, roads, and buildings.'],
  ['Radar shadow', 'An area hidden from a side-looking radar by mountains or steep terrain. It can have weak or missing radar returns.'],
  ['Remote sensing', 'Learning about Earth from instruments on satellites or aircraft rather than measuring every location on the ground.'],
  ['Resolution', 'The approximate ground size represented by one pixel. Smaller pixels show finer spatial detail but do not automatically guarantee greater accuracy.'],
  ['SAR', 'Synthetic Aperture Radar. It actively sends microwave energy toward Earth and measures the return, allowing observations through clouds and at night.'],
  ['Sentinel-1', 'A European radar satellite mission. Its SAR observations are the input used by the SIENA flood product shown here.'],
  ['SIENA', 'A flood-mapping product derived from Sentinel-1 radar. This demo displays approximately 30-meter classifications for selected satellite passes.'],
  ['VIIRS', 'Visible Infrared Imaging Radiometer Suite, an optical and infrared sensor on JPSS satellites. The flood product shown here is a 375-meter daily composite.'],
]

const FAQS = [
  ['Does red mean a house is flooded?', 'No. Red means that a satellite product classified the surrounding pixel as floodwater. It cannot confirm conditions inside a building, water depth, road safety, or damage.'],
  ['Why do SIENA and VIIRS disagree?', 'They use different sensors, pixel sizes, observation times, algorithms, and reference-water data. Clouds affect VIIRS; radar geometry and vegetation affect SIENA. A disagreement is useful evidence of uncertainty, not proof that one product is always wrong.'],
  ['Why does SIENA show more detail?', 'Its pixels are about 30 meters across, compared with about 375 meters for VIIRS. One VIIRS pixel covers roughly the area of more than 150 SIENA pixels, so narrow rivers and small flooded fields are blended together in VIIRS.'],
  ['Does 30-meter resolution mean 30-meter accuracy?', 'No. Resolution is pixel size, not positional or classification accuracy. Terrain, vegetation, buildings, geolocation, processing, and the flood algorithm all affect the result.'],
  ['Can radar see through clouds?', 'Microwave radar signals generally pass through clouds, so SAR works in cloudy weather and at night. Radar still has limitations, including shadows in steep terrain, confusing reflections in cities, and reduced sensitivity under dense vegetation.'],
  ['Why are some VIIRS areas transparent?', 'VIIRS needs a usable optical or infrared view. Cloud, shadow, missing data, and dry cells are transparent in the display. A transparent pixel is not proof of dry land.'],
  ['What does floodwater fraction mean?', 'VIIRS estimates how much of each 375-meter pixel is water. A mixed pixel may include water, land, roads, and buildings. The fraction describes surface coverage, not depth.'],
  ['Why is permanent water shown?', 'Normal water provides a reference. It helps you see where mapped water is ordinary coastline, lake, or river channel and where the product suggests water expanded onto usually dry land.'],
  ['Are paired observations exact snapshots?', 'A SIENA or Copernicus GFM layer comes from a particular Sentinel-1 pass. VIIRS is a daily composite that can combine observations over many hours. The maps therefore do not necessarily represent the same minute, and FloodLens shows the acquisition gap.'],
  ['What does the research-summary overlap mean?', 'This preliminary method aligns the products on a documented common grid, excludes invalid optical cells, and divides their shared flood-detection area by the area detected by either product. FloodLens withholds the headline result when less than 50% of the analysis area is comparable. It is inter-product agreement, not accuracy, validation, or probability.'],
  ['Why show a river gauge?', 'A gauge measures how much water passes one point in the river. Satellite maps observe where water may have spread over a wider landscape. Seeing both connects the event’s timing and spatial footprint, but neither measurement can substitute for the other.'],
  ['Is the FEMA layer a model of this event?', 'No. The NFHL shows regulatory flood-hazard zones derived from flood studies. It is not a December 2025 forecast, simulation, observation, property determination, or ground truth.'],
  ['Did AI classify the flood pixels?', 'No. SIENA, Copernicus, and NOAA produced the flood classifications. AI tools assisted with software research, implementation, testing, and documentation; deterministic scripts prepared and summarized the provider data.'],
  ['Can I use this for emergency decisions?', 'No. This is an educational comparison demo. Conditions can change rapidly, and satellite products contain errors and delays. Follow local emergency management, National Weather Service alerts, road closures, and direct observations.'],
]

export function LearningCenter({ onClose, embedded = false }: LearningCenterProps) {
  const [query, setQuery] = useState('')
  const filteredTerms = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    if (!normalized) return GLOSSARY
    return GLOSSARY.filter(([term, definition]) =>
      `${term} ${definition}`.toLowerCase().includes(normalized),
    )
  }, [query])

  useEffect(() => {
    if (embedded) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose, embedded])

  return (
    <div className={embedded ? "learning-page" : "learning-backdrop"} role="presentation">
      <article
        className="learning-center"
        role={embedded ? undefined : "dialog"}
        aria-modal={embedded ? undefined : true}
        aria-labelledby="learning-title"
      >
        <header className="learning-header">
          <div>
            <span className="eyebrow">Flood map learning center</span>
            <h1 id="learning-title">How to read this map</h1>
          </div>
          <button type="button" className="close-guide" onClick={onClose}>
            <span aria-hidden="true">×</span>
            {embedded ? 'Back to maps' : 'Close'}
          </button>
        </header>

        <nav className="learning-nav" aria-label="Guide sections">
          <a href="#quick-start">Quick start</a>
          <a href="#products">The products</a>
          <a href="#differences">Why they differ</a>
          <a href="#faq">Questions</a>
          <a href="#glossary">Glossary</a>
        </nav>

        <div className="learning-content">
          <section id="quick-start" className="learning-section">
            <span className="section-number">01</span>
            <h2>Read the comparison in five steps</h2>
            <ol className="reading-steps">
              <li><strong>Choose a date.</strong><span>Both panels update to products associated with that day.</span></li>
              <li><strong>Start with the labels.</strong><span>The left map is fine-detail radar; the right is a broad daily optical composite.</span></li>
              <li><strong>Find colored flood areas.</strong><span>Use the legend to distinguish flood detections from blue reference water. Transparent areas can be dry, obscured, or outside coverage.</span></li>
              <li><strong>Inspect the same place.</strong><span>Pan or zoom either map. Both move together, and the linked cursor marks the matching location.</span></li>
              <li><strong>Treat differences as uncertainty.</strong><span>Never assume blank space means dry or that one colored pixel confirms conditions on the ground.</span></li>
            </ol>
            <aside className="plain-language-note">
              <strong>What this app answers:</strong> “Where did two satellite-derived
              products indicate surface water around a reported flood event, and how
              did those indications differ?”
              <br />
              <strong>What it does not answer:</strong> water depth, current road
              safety, building damage, or whether a specific property is safe.
            </aside>
          </section>

          <section id="products" className="learning-section">
            <span className="section-number">02</span>
            <h2>Two different ways of observing floodwater</h2>
            <div className="sensor-explainers">
              <article>
                <span className="sensor-icon radar">S1</span>
                <div>
                  <h3>Sentinel-1 SAR · SIENA or Copernicus GFM · 20–30 m</h3>
                  <p>Synthetic Aperture Radar sends microwave signals toward Earth and measures what returns. Smooth open water often reflects energy away from the satellite and appears dark, which can help an algorithm separate water from land. Archived events can use SIENA; current global events use Copernicus GFM when coverage is available.</p>
                  <p><strong>Strengths:</strong> works through clouds, works at night, and preserves narrow spatial detail.</p>
                  <p><strong>Watch for:</strong> radar shadow near mountains, complex reflections in cities, wind-roughened water, wet soil, ice or snow, and flooding hidden under vegetation.</p>
                </div>
              </article>
              <article>
                <span className="sensor-icon optical">V</span>
                <div>
                  <h3>NOAA/JPSS VIIRS · daily composite · about 375 m</h3>
                  <p>VIIRS measures visible and infrared light. NOAA combines available observations into a one-day flood product and estimates the water-covered fraction of each coarse pixel.</p>
                  <p><strong>Strengths:</strong> wide-area, frequently updated coverage that provides regional context.</p>
                  <p><strong>Watch for:</strong> clouds, cloud shadows, darkness, mixed pixels, snow, vegetation, and the fact that a daily composite spans time.</p>
                </div>
              </article>
            </div>
            <div className="resolution-analogy">
              <div className="pixel fine"><i /><span>One SIENA pixel<br />about 30 × 30 m</span></div>
              <div className="versus">compared with</div>
              <div className="pixel coarse"><i /><span>One VIIRS pixel<br />about 375 × 375 m</span></div>
              <p>A VIIRS pixel covers roughly <strong>156 times more ground area</strong> than a SIENA pixel. Imagine comparing a small building lot with several city blocks.</p>
            </div>
          </section>

          <section id="differences" className="learning-section">
            <span className="section-number">03</span>
            <h2>Why matching maps do not perfectly match</h2>
            <div className="difference-grid">
              <article><strong>Timing</strong><p>Water can rise or recede between a radar pass and observations included in a daily composite.</p></article>
              <article><strong>Pixel size</strong><p>A narrow flooded strip may fill many 30 m pixels but only a small fraction of one 375 m pixel.</p></article>
              <article><strong>Clouds and shadows</strong><p>Clouds limit VIIRS; mountains and viewing geometry can limit radar.</p></article>
              <article><strong>Surface conditions</strong><p>Buildings, vegetation, wind, wet soil, snow, and ice affect the sensors differently.</p></article>
              <article><strong>Algorithms</strong><p>Each product uses different tests, thresholds, and reference maps to decide what counts as water.</p></article>
              <article><strong>Uncertainty</strong><p>Every classification can contain false positives, false negatives, and no-data areas.</p></article>
            </div>
            <p className="interpretation-rule"><strong>A good interpretation:</strong> agreement can increase confidence when coverage and timing are comparable; disagreement tells you to inspect those conditions and seek another source. It does not establish that one map is universally better.</p>
          </section>

          <section className="learning-section">
            <span className="section-number">04</span>
            <h2>Dates, color, and coverage</h2>
            <p>The selected date groups products for comparison. SIENA represents a named satellite scene collected during a short pass. VIIRS represents a one-day blend. Exact acquisition times appear in the product details under the map.</p>
            <p>Color is categorical evidence, not a photograph. SAR flood pixels are red. VIIRS follows the provider color table: gray clouds and shadows, white snow, cyan river/lake ice, purple mixed ice/water, blue normal water, and a separate flood-fraction scale. Dry land/background is transparent, as is missing coverage. Cloud-covered ground has no reliable optical flood observation; compare it with SAR.</p>
            <p>Prepared overlays are clipped to each event area for quick viewing. Clipping changes only what is displayed—not the original source product. Provider links and ownership labels preserve provenance; current GFM tiles may be served by the official Copernicus/EODC service.</p>
            <p>For Seattle research dates, a preliminary method samples both products onto a 100 m UTM grid within a documented Snoqualmie Valley window. SIENA class 3 counts as flood; VIIRS values 101–200 retain their 1–100% water fraction, while class 15 is reported separately because no fraction was retrieved. Cloud, shadow, snow, ice, and no-data cells are excluded from comparison. SIENA whole-area measurements are separated from the co-observed mask, and headline agreement is withheld below 50% comparable coverage. Shared detection divided by the detection union is agreement—not accuracy.</p>
            <p>The nearby USGS hydrograph answers “how much water passed this river point over time.” The satellite layers answer “where did each sensor product detect surface inundation.” The optional FEMA NFHL answers a third, different question: “where do regulatory flood studies map hazard zones.” It is not a simulation of the selected event.</p>
          </section>

          <section id="faq" className="learning-section">
            <span className="section-number">05</span>
            <h2>Frequently asked questions</h2>
            <div className="faq-list">
              {FAQS.map(([question, answer]) => (
                <details key={question}>
                  <summary>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </section>

          <section id="glossary" className="learning-section glossary-section">
            <span className="section-number">06</span>
            <h2>Searchable glossary</h2>
            <label className="glossary-search">
              <span>Find a flood or satellite term</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Try “resolution,” “SAR,” or “inundation”"
              />
            </label>
            <p className="result-count">{filteredTerms.length} terms shown</p>
            <dl className="glossary-grid">
              {filteredTerms.map(([term, definition]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{definition}</dd>
                </div>
              ))}
            </dl>
            {filteredTerms.length === 0 && (
              <p className="empty-glossary">No matching term. Try a shorter word.</p>
            )}
          </section>

          <section className="learning-section safety-section">
            <span className="section-number">07</span>
            <h2>Data sources and responsible use</h2>
            <p>FloodLens compares Sentinel-1 SAR flood classifications—SIENA for supplied archives or Copernicus GFM for current global events—with the NOAA/JPSS VIIRS one-day Flood Inundation Map. Owned source files and generated event previews are stored in the project’s Cloudflare R2 archive when available; every observation retains a direct provider link.</p>
            <p>Satellite flood maps are valuable for regional awareness but must be checked against gauges, forecasts, local reports, aerial imagery, and field observations. They are not property surveys or emergency routing tools.</p>
            <p>USGS measurements are generally public-domain federal data and retain provisional or approved status. NOAA, FEMA, Copernicus, and EODC source terms and disclaimers apply to their services. Qing (Henry) Yang has granted permission to use and display SIENA products in FloodLens. See Sources & methods for the SIENA and VIIRS paper citations; permission for unrelated redistribution is not implied.</p>
            <div className="safety-callout"><strong>Safety:</strong> Never drive or walk into floodwater. For an active event, follow local officials and the National Weather Service. Call emergency services when life or safety is at risk.</div>
          </section>
        </div>
      </article>
    </div>
  )
}
