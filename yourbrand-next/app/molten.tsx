import type { ReactNode } from "react";

export function Campaign({ english, hidden, children, notice }: { english: boolean; hidden: boolean; children: ReactNode; notice: ReactNode }) {
  return (
    <div id="home-campaign" className="mit-root" hidden={hidden}>
      <section id="hero" className="mit-hero" aria-labelledby="hero-title">
        <div id="molten-loader" className="mit-loader" aria-hidden="true" hidden={true}><canvas id="molten-loader-canvas"></canvas></div>
        <div className="mit-head">
          <h1 className="mit-mark" id="hero-title" tabIndex={-1}><img id="molten-name" src="/assets/yourbrand/wordmark-asphalt.svg" width={767} height={112} alt="YOURBRAND" /></h1>
          <p className="mit-tag">{english ? "For the rhythm of the city." : "Untuk ritme kota."}</p>
        </div>
        <canvas id="molten-ink" className="mit-inkc" aria-hidden="true"></canvas>
        <img id="molten-gadget" className="mit-gadget" src="/assets/yourbrand/hero-hoodie.png" width={512} height={512} alt="Hoodie Sore" />
        <a className="mit-cue button primary" href="#padu-padan">{english ? "Explore the collection" : "Lihat koleksi"}</a>
      </section>
      <section className="mit-reel" id="molten-reel" aria-labelledby="reel-title">
        <div className="mit-reel-pin">
          <div className="mit-reel-card" id="molten-reel-card">
            <div className="mit-reel-img" id="molten-reel-image" role="img" aria-label="Foto kampanye dua model YOURBRAND di selasar beton."></div>
            <h2 id="reel-title" className="mit-reel-cap">{english ? "For days that keep moving." : "Untuk hari yang terus bergerak."}</h2>
          </div>
        </div>
      </section>
      <section className="mit-about" id="molten-about" aria-label="Manifesto">
        <svg className="mit-about-edge" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path id="molten-edge" d="M0,88 C25,12 75,12 100,88 L100,101 L0,101 Z" fill="currentColor"/>
        </svg>
        <div className="mit-about-body">
          <p className="mit-manifesto" data-line="">{english ? "Unisex streetwear for everyday city life. Relaxed tees, hoodies, jackets, and trousers in neutrals made to go together." : "Koleksi streetwear unisex untuk hari biasa di kota. Kaos, hoodie, jaket, dan celana berpotongan santai hadir dalam warna netral yang mudah dipadukan."}</p>
        </div>
      </section>
      <section className="mit-works" id="padu-padan" aria-labelledby="looks-title">
        <canvas className="mit-works-c" id="molten-works-canvas" aria-hidden="true"></canvas>
        <h2 id="looks-title" tabIndex={-1}>Collection</h2>
        {notice}
        <ul className="mit-grid" id="molten-grid">{children}</ul>
      </section>
    </div>
  );
}

export function StoreFooter({ english, rateDate }: { english: boolean; rateDate: string }) {
  return (
    <footer className="mit-foot" id="molten-footer">
  <canvas className="mit-foot-c" id="molten-footer-canvas" aria-hidden="true"></canvas>
  <nav className="mit-foot-social" aria-label="Profil online">
    <a href="https://www.linkedin.com/in/syahrezasetya/" aria-label="LinkedIn" target="_blank" rel="noopener noreferrer">
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M0 1.15C0 .515.527 0 1.176 0h13.648C15.474 0 16 .515 16 1.15v13.7c0 .636-.526 1.15-1.176 1.15H1.176C.527 16 0 15.486 0 14.85zm4.943 12.244V6.169H2.542v7.225zm-1.2-8.212c.837 0 1.359-.556 1.359-1.25-.015-.709-.521-1.25-1.344-1.25-.824 0-1.36.541-1.36 1.25 0 .694.521 1.25 1.328 1.25zm4.908 8.212V9.359c0-.216.016-.432.08-.586.173-.432.568-.879 1.232-.879.869 0 1.217.662 1.217 1.634v3.866h2.401V9.25c0-2.22-1.185-3.252-2.765-3.252-1.274 0-1.845.7-2.165 1.193v.025h-.016l.016-.025V6.169h-2.4c.03.678 0 7.225 0 7.225z"/></svg>
    </a>
    <a href="https://github.com/syahreza0511" aria-label="GitHub" target="_blank" rel="noopener noreferrer">
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8"/></svg>
    </a>
  </nav>
  <a href="#home"><img id="molten-sign" src="/assets/yourbrand/wordmark-cream.svg" width={767} height={112} alt="YOURBRAND" /></a>
  <div className="mit-foot-row">
    {english && <p className="small">USD prices are estimates based on the {rateDate} reference rate. Orders are recorded in IDR.</p>}
    <p className="small">{english ? "YOURBRAND portfolio. Photos, inventory, and payments use demo data." : "Prototipe YOURBRAND. Foto, stok, dan transaksi memakai data contoh."}</p>
    <nav aria-label="Navigasi toko"><a href="#koleksi">{english ? "Catalog" : "Katalog"}</a><a href="#pesanan">{english ? "Orders" : "Pesanan"}</a><a href="#keranjang">{english ? "Cart" : "Keranjang"}</a></nav>
  </div>
</footer>
  );
}
