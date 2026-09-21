export function SourceReferences() {
  return (
    <section
      className="national-evidence"
      aria-label="Scientific sources and permissions"
    >
      <h2>Scientific sources & credits</h2>
      <p>
        FloodLens is developed by Akshatha Arunkumar. SIENA products are
        provided by Qing (Henry) Yang, University of Maryland, with permission
        to use and display them in this project. VIIRS daily composites are
        produced by NOAA and publicly distributed through its AWS archive.
      </p>
      <ul>
        <li>
          <a
            href="https://doi.org/10.3389/frwa.2026.1871753"
            target="_blank"
            rel="noreferrer"
          >
            Yang, Q. (2026). Operational SAR flood mapping as a full-stack
            systems problem: an AI-enabled perspective. Frontiers in Water, 8,
            1871753. ↗
          </a>
        </li>
        <li>
          <a
            href="https://doi.org/10.1016/j.rse.2017.09.032"
            target="_blank"
            rel="noreferrer"
          >
            Li, S., et al. (2018). Automatic near real-time flood detection
            using Suomi-NPP/VIIRS data. Remote Sensing of Environment, 204,
            672–689. ↗
          </a>
        </li>
        <li>
          <a
            href="https://github.com/QingYang6/SIENA"
            target="_blank"
            rel="noreferrer"
          >
            SIENA source code and raster utilities ↗
          </a>
        </li>
      </ul>
      <details>
        <summary>Class values, fractions and comparison limits</summary>
        <p>
          SIENA is categorical; VIIRS estimates a water fraction, not a
          probability that its classification is correct. A 30% water fraction
          means water occupies an estimated 30% of the pixel. Comparisons must
          aggregate SAR observations to a common footprint and use consistent
          water definitions.
        </p>
        <p>
          The delivered SIENA RGB archives and the current provider code encode
          reference water as 1 and flood as 3. A separate provider description
          specifies flood as 2; the ingestion checks each file’s palette and
          records its encoding. Raw SIENA masks use 1 for water and 0 for
          non-water. Background/no-data in a display layer is not evidence of
          dry ground.
        </p>
        <p>
          The NOAA VFM GeoTIFFs used here store retrieved fractions as 101–200
          (subtract 100 for the percentage), with separate weather and water
          classes. In this encoding, 30 is cloud and 99 is normal open water;
          these must not be treated as percentages. Other product encodings
          require their own verified definitions.
        </p>
        <p>
          No calibrated pixel uncertainty or separate quality product is
          supplied for these SIENA/VIIRS files. Cloud and ice classes describe
          observation conditions. The VIIRS daily interval does not identify
          each pixel’s contributing acquisition time. Agreement between products
          is not independent validation.
        </p>
      </details>
    </section>
  )
}
