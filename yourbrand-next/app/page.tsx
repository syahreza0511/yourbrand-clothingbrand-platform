"use client";

import Script from "next/script";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Campaign, StoreFooter } from "./molten";
import visualData from "./visual-data.json";
import "./storefront.css";

type Variant = { id: string; color: string; size: string; stock: number };
type Product = {
  id: string; name: string; category: string; collection: string; description: string;
  price: number; photo: number; variants: Variant[];
};
type User = { id: string; email: string; name: string };
type Line = { skuId: string; quantity: number; price: number; productName: string; color: string; size: string; photo: number };
type Quote = {
  id: string; lines: Line[]; subtotal: number; shipping: number; total: number;
  expiresAt: string | number; address: string;
};
type Order = Quote & {
  status: "pending_payment" | "paid" | "expired"; paymentStatus: Outcome | null;
  paymentAttemptId?: string | null; trackingNumber: string | null;
  shippingStatus: "unshipped" | "shipped";
};
type Outcome = "succeeded" | "failed" | "pending";
type Money = (rupiah: number) => string;
type Copy = (id: string, en: string) => string;
type VisualProduct = (typeof visualData.products)[number];
const visual = new Map<string, VisualProduct>(visualData.products.map(product => [product.id, product]));
const collectionOrder = ["sore", "rute", "arus", "aras", "lapis", "sumbu", "jejak", "pagi", "rakit", "sela", "lintas", "teduh"];
const colorNames: Record<string, string> = { Hitam: "Black", Abu: "Gray", Krem: "Cream", Lumut: "Olive", Biru: "Blue", "Satu ukuran": "One size" };
const categoryNames: Record<string, string> = { Kaos: "Tees", Hoodie: "Hoodies", Celana: "Trousers", Jaket: "Jackets", Aksesori: "Accessories", Topi: "Caps" };
const collectionNames: Record<string, string> = { ruang: "Room to Move", harian: "Everyday Studio", luar: "Beyond the City" };

class StoreError extends Error {
  constructor(message: string, readonly code: string) { super(message); }
}
async function request<T>(route: string, method = "GET", data?: unknown, key?: string): Promise<T> {
  const response = await fetch("/api/store/" + route, {
    method, credentials: "same-origin", cache: "no-store",
    headers: { ...(data ? { "Content-Type": "application/json" } : {}), ...(key ? { "Idempotency-Key": key } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new StoreError(result?.message || "The store is temporarily unavailable.", result?.error || "UNAVAILABLE");
  if (!result) throw new StoreError("The store returned an invalid response.", "UNAVAILABLE");
  return result;
}
function errorText(error: unknown, copy: Copy) {
  const message = error instanceof Error ? error.message : "";
  const code = error instanceof StoreError ? error.code : "";
  if (/STOCK/.test(code)) return copy("Stok berubah. Sesuaikan jumlah di keranjang dan coba lagi.", "Stock changed. Adjust your cart and try again.");
  if (/QUOTE|PRICE_CHANGED|CART_CHANGED/.test(code)) return copy("Ringkasan pesanan sudah berubah. Tinjau total terbaru sebelum melanjutkan.", "Your quote has changed. Review the latest total to continue.");
  if (/AUTH|LOGIN|CREDENTIAL/.test(code)) return copy("Periksa sesi atau email dan kata sandimu, lalu coba lagi.", message || "Check your session or credentials and try again.");
  return copy(message || "Gagal menghubungi toko. Coba lagi.", message || "The store is unavailable. Try again.");
}
function parseRoute() {
  const [path, search] = window.location.hash.slice(1).split("?");
  return { path: path || "home", color: new URLSearchParams(search).get("warna") ?? "" };
}
function productHref(id: string, color?: string) {
  return "#produk/" + id + (color ? "?warna=" + encodeURIComponent(color) : "");
}
const usdMoney = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const rupiahMoney = new Intl.NumberFormat("id-ID");
const fallbackRate = { rate: 18372, date: "2026-12-11" };
function nameFor(product: Product, english: boolean) { return english ? visual.get(product.id)?.en.name ?? product.name : product.name; }
function colorFor(color: string, english: boolean) { return english ? colorNames[color] ?? color : color; }
function photoFor(product: Product, color: string) { return visual.get(product.id)?.colors.find(item => item.name === color)?.photo ?? product.photo; }
function formatDeadline(value: string | number, english: boolean) {
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toLocaleString(english ? "en-GB" : "id-ID") : "—";
}

function Photo({ index, label }: { index: number; label: string }) {
  return <span role="img" aria-label={label} className="photo" data-photo={index} />;
}
function Title({ children }: { children: React.ReactNode }) {
  return <h1 id="store-page-title" tabIndex={-1}>{children}</h1>;
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="yb-notice">{children}</p>;
}
function Totals({ value, money, copy }: { value: Pick<Quote, "subtotal" | "shipping" | "total">; money: Money; copy: Copy }) {
  return <dl className="yb-totals">
    <div><dt>Subtotal</dt><dd>{money(value.subtotal)}</dd></div>
    <div><dt>{copy("Ongkir", "Shipping")}</dt><dd>{money(value.shipping)}</dd></div>
    <div><dt>Total</dt><dd>{money(value.total)}</dd></div>
  </dl>;
}
function Lines({ lines, english, money, busy, copy, change }: { lines: Line[]; english: boolean; money: Money; busy?: boolean; copy: Copy; change?: (skuId: string, quantity: number) => void }) {
  return <ul className="yb-lines">
    {lines.map(line => <li key={line.skuId} className="line-item">
      <Photo index={line.photo} label={line.productName} />
      <div className="stack">
        <h3>{line.productName}</h3>
        <p className="muted">{colorFor(line.color, english)} · {colorFor(line.size, english)} · {line.skuId}</p>
        <p>{line.quantity} × {money(line.price)} <strong className="yb-line-total">{money(line.quantity * line.price)}</strong></p>
        {change && <div className="actions yb-quantity">
          <button className="choice" type="button" onClick={() => change(line.skuId, line.quantity - 1)} aria-label={copy("Kurangi jumlah ", "Decrease quantity for ") + line.productName + " " + line.skuId} disabled={busy}>−</button>
          <button className="choice" type="button" onClick={() => change(line.skuId, line.quantity + 1)} aria-label={copy("Tambah jumlah ", "Increase quantity for ") + line.productName + " " + line.skuId} disabled={busy}>+</button>
          <button className="text-button" type="button" onClick={() => change(line.skuId, 0)} disabled={busy}>{copy("Hapus", "Remove")}</button>
        </div>}
      </div>
    </li>)}
  </ul>;
}
function SizeGuide({ product, copy }: { product: Product; copy: Copy }) {
  const guide = visual.get(product.id)?.sizeGuide;
  if (!guide?.length) return null;
  const columns: Array<[string,string,string]> = [
    ["width","Lebar","Width"], ["length","Panjang","Length"], ["waist","Pinggang","Waist"],
    ["inseam","Jahitan dalam","Inseam"], ["circumference","Lingkar","Circumference"], ["visor","Visor","Visor"],
  ];
  const active = columns.filter(([key]) => key in guide[0]);
  if (!active.length) return null;
  return <details className="pdp-information"><summary>{copy("Panduan ukuran", "Size guide")}</summary>
    <div className="yb-table"><table><caption>{copy("Ukuran dalam sentimeter", "Measurements in centimetres")}</caption>
      <thead><tr><th scope="col">{copy("Ukuran", "Size")}</th>{active.map(([key, id, en]) => <th scope="col" key={key}>{copy(id,en)}</th>)}</tr></thead>
      <tbody>{guide.map(row => <tr key={row.size}><th scope="row">{row.size}</th>{active.map(([key]) => <td key={key}>{(row as Record<string, string | number>)[key]}</td>)}</tr>)}</tbody>
    </table></div>
  </details>;
}
function ProductView({ product, startingColor, copy, english, money, account, busy, add }: {
  product: Product; startingColor: string; copy: Copy; english: boolean; money: Money; account: User | null; busy: boolean;
  add: (id: string) => void;
}) {
  const colors = [...new Set(product.variants.map(v => v.color))];
  const [color, setColor] = useState(colors.includes(startingColor) ? startingColor : colors[0] ?? "");
  const [size, setSize] = useState("");
  const variants = product.variants.filter(v => v.color === color);
  const chosen = variants.find(v => v.size === size) ?? (variants.length === 1 ? variants[0] : undefined);
  const name = nameFor(product, english);
  return <div className="pdp">
    <div className="pdp-visual stack">
      <a className="link" href="#koleksi">{copy("Kembali ke katalog", "Back to catalog")}</a>
      <Photo index={photoFor(product, color)} label={name + " · " + colorFor(color, english)} />
    </div>
    <div className="pdp-copy stack">
      <div><Title>{name}</Title><p className="money">{money(product.price)}</p></div>
      <p>{english ? visual.get(product.id)?.en.description ?? product.description : product.description}</p>
      <fieldset className="fieldset"><legend>{copy("Warna", "Color")}</legend>
        <div className="actions">{colors.map(option => <button type="button" className="choice" data-active={color === option} aria-pressed={color === option} key={option} onClick={() => { setColor(option); setSize(""); }}>{colorFor(option, english)}</button>)}</div>
      </fieldset>
      <fieldset className="fieldset"><legend>{copy("Ukuran", "Size")}</legend>
        <div className="actions">{variants.map(option => <button type="button" className="choice" data-active={chosen?.id === option.id} aria-pressed={chosen?.id === option.id} disabled={option.stock === 0} key={option.id} onClick={() => setSize(option.size)}>
          {colorFor(option.size, english)}{option.stock === 0 && <small> · {copy("Habis", "Sold out")}</small>}
        </button>)}</div>
      </fieldset>
      <SizeGuide product={product} copy={copy} />
      <p aria-live="polite" className="muted">{chosen ? chosen.stock > 0 ? copy(chosen.stock + " tersedia", chosen.stock + " in stock") : copy("Stok habis", "Sold out") : copy("Pilih ukuran untuk melihat stok.", "Choose a size to see availability.")}</p>
      {account ? <button type="button" className="button primary" disabled={busy || !chosen?.stock} onClick={() => chosen && add(chosen.id)}>{copy("Tambah ke keranjang", "Add to cart")}</button>
        : <a className="button primary" href="#akun">{copy("Masuk untuk belanja", "Sign in to shop")}</a>}
    </div>
  </div>;
}
function Catalog({ products, english, money, copy }: { products: Product[]; english: boolean; money: Money; copy: Copy }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [collection, setCollection] = useState("");
  const categories = [...new Set(products.map(p => p.category))];
  const visible = products.filter(p => (!category || p.category === category) && (!collection || p.collection === collection) &&
    (!search.trim() || (p.name + " " + nameFor(p, english)).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())));
  return <section className="stack">
    <Title>{copy("Katalog produk YOURBRAND", "YOURBRAND product catalog")}</Title>
    <div className="yb-filters">
      <label>{copy("Cari produk", "Search products")}<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>{copy("Kategori", "Category")}<select value={category} onChange={event => setCategory(event.target.value)}>
        <option value="">{copy("Semua kategori", "All categories")}</option>
        {categories.map(option => <option value={option} key={option}>{english ? categoryNames[option] ?? option : option}</option>)}
      </select></label>
      <label>{copy("Koleksi", "Collection")}<select value={collection} onChange={event => setCollection(event.target.value)}>
        <option value="">{copy("Semua koleksi", "All collections")}</option>
        {visualData.collections.map(option => <option value={option.id} key={option.id}>{english ? collectionNames[option.id] ?? option.name : option.name}</option>)}
      </select></label>
    </div>
    {!!visible.length ? <div className="product-grid">{visible.map(product => {
      const name = nameFor(product, english);
      return <article key={product.id} className="product-card"><a href={productHref(product.id)}>
        <Photo index={product.photo} label={name} />
        <h3>{name}</h3><p className="money">{money(product.price)}</p>
      </a></article>;
    })}</div> : <Empty>{copy("Tidak ada produk yang cocok.", "No products match your filters.")}</Empty>}
  </section>;
}

function LoginForm({ copy, account, busy, auth }: {
  copy: Copy; account: User | null; busy: boolean;
  auth: (action: "register" | "login" | "logout" | "demo", data?: FormData) => void;
}) {
  const [register, setRegister] = useState(false);
  if (account) return <section className="stack yb-auth">
    <Title>{copy("Akun", "Account")}</Title><p><strong>{account.name}</strong>{account.email ? " · " + account.email : ""}</p>
    <button className="button" type="button" disabled={busy} onClick={() => auth("logout")}>{copy("Keluar", "Sign out")}</button>
  </section>;
  return <section className="stack yb-auth">
    <Title>{register ? copy("Daftar", "Create an account") : copy("Masuk", "Sign in")}</Title>
    <form className="stack yb-form" onSubmit={event => { event.preventDefault(); auth(register ? "register" : "login", new FormData(event.currentTarget)); }}>
      {register && <label>{copy("Nama", "Name")}<input name="name" autoComplete="name" required maxLength={100} /></label>}
      <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>{copy("Kata sandi", "Password")}<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} required minLength={register ? 8 : undefined} maxLength={128} /></label>
      <div className="actions">
        <button className="button primary" type="submit" disabled={busy}>{register ? copy("Buat akun", "Create account") : copy("Masuk", "Sign in")}</button>
        <button className="button" type="button" disabled={busy} onClick={() => setRegister(value => !value)}>{register ? copy("Sudah punya akun", "I have an account") : copy("Daftar", "Register")}</button>
      </div>
    </form>
    {!register && process.env.NEXT_PUBLIC_YOURBRAND_DEMO_SIGN_INS === "true" &&
      <button className="button" type="button" disabled={busy} onClick={() => auth("demo")}>{copy("Coba akun demo", "Try a demo account")}</button>}
  </section>;
}

function orderStatus(order: Order, copy: Copy) {
  if (order.shippingStatus === "shipped") return copy("Dikirim", "Shipped");
  if (order.status === "paid") return copy("Dibayar", "Paid");
  if (order.status === "expired") return copy("Kedaluwarsa", "Expired");
  if (order.paymentStatus === "pending") return copy("Sedang diperiksa", "Payment under review");
  if (order.paymentStatus === "failed") return copy("Pembayaran gagal", "Payment failed");
  return copy("Menunggu pembayaran", "Awaiting payment");
}
export default function Storefront() {
  const [route, setRoute] = useState({ path: "home", color: "" });
  const [english, setEnglish] = useState(false);
  const [exchangeRate, setExchangeRate] = useState(fallbackRate);
  const money: Money = rupiah => english ? usdMoney.format(rupiah / exchangeRate.rate) : "Rp" + rupiahMoney.format(rupiah);
  const [products, setProducts] = useState<Product[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [account, setAccount] = useState<User | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [privateLoading, setPrivateLoading] = useState(false);
  const [privateError, setPrivateError] = useState("");
  const [cart, setCart] = useState<Line[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [address, setAddress] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const quoteKey = useRef("");
  const paymentKeys = useRef(new Map<string, string>());
  const backToProduct = useRef("");
  const catalogSequence = useRef(0);
  const orderSequence = useRef(0);
  const mounted = useRef(false);
  const copy: Copy = (id, en) => english ? en : id;
  const home = route.path === "home" || route.path === "padu-padan";
  const productId = route.path.startsWith("produk/") ? route.path.slice(7) : "";
  const orderId = route.path.startsWith("pesanan/") ? route.path.slice(8) : "";

  async function loadCatalog() {
    const sequence = ++catalogSequence.current;
    try {
      const data = await request<{ products: Product[] }>("catalog");
      if (sequence === catalogSequence.current) { setProducts(data.products); setCatalogError(""); }
    } catch (error) {
      if (sequence === catalogSequence.current) setCatalogError(errorText(error, copy));
    } finally {
      if (sequence === catalogSequence.current) setCatalogLoading(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    const syncRoute = () => {
      const next = parseRoute();
      if (next.path.startsWith("produk/")) backToProduct.current = window.location.hash;
      setRoute(next);
    };
    syncRoute();
    const status = new URL(window.location.href).searchParams.get("auth");
    if (status === "confirmed") setFeedback({text: "Email dikonfirmasi. Akun siap digunakan."});
    if (status === "confirmation-error") setFeedback({text: "Tautan konfirmasi sudah tidak berlaku. Coba masuk kembali.", error: true});
    window.addEventListener("hashchange", syncRoute);
    void loadCatalog();
    request<{user: User | null}>("session").then(data => {
      if (mounted.current) setAccount(data.user);
    }).catch(error => {
      if (mounted.current) setFeedback({text: errorText(error, copy), error: true});
    }).finally(() => {
      if (mounted.current) setSessionLoading(false);
    });
    return () => { mounted.current = false; window.removeEventListener("hashchange", syncRoute); };
    // Initial browser fetches use the default storefront locale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!english) return;
    let active = true;
    request<typeof fallbackRate>("exchange-rate").then(rate => {
      if (active) setExchangeRate(rate);
    }).catch(() => { /* Keep the last available reference rate. */ });
    return () => { active = false; };
  }, [english]);
  useEffect(() => { document.documentElement.lang = english ? "en" : "id"; }, [english]);
  useEffect(() => {
    const target = route.path === "padu-padan" ? "looks-title" : home ? "hero-title" : "store-page-title";
    const frame = requestAnimationFrame(() => {
      if (route.path === "padu-padan") document.getElementById("padu-padan")?.scrollIntoView();
      else window.scrollTo(0, 0);
      if (window.location.hash) document.getElementById(target)?.focus({preventScroll: true});
    });
    return () => cancelAnimationFrame(frame);
  }, [route.path, home]);
  useEffect(() => {
    if (!account) { setCart([]); setOrders([]); setPrivateError(""); setPrivateLoading(false); return; }
    let active = true;
    setPrivateLoading(true);
    setPrivateError("");
    Promise.all([request<{items: Line[]}>("cart"), request<{orders: Order[]}>("orders")]).then(([currentCart, orderHistory]) => {
      if (active) { setCart(currentCart.items); setOrders(orderHistory.orders); }
    }).catch(error => {
      if (active) setPrivateError(errorText(error, copy));
    }).finally(() => { if (active) setPrivateLoading(false); });
    return () => { active = false; };
    // Account changes isolate reads and clear the previous account's data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);
  useEffect(() => {
    if (!account || !orderId) return;
    let active = true;
    const sequence = ++orderSequence.current;
    request<{order: Order}>("orders/" + encodeURIComponent(orderId)).then(({order}) => {
      if (active && sequence === orderSequence.current) setOrders(current => current.some(item => item.id === order.id) ? current.map(item => item.id === order.id ? order : item) : [order, ...current]);
    }).catch(error => {
      if (active && sequence === orderSequence.current) setFeedback({text: errorText(error, copy), error: true});
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, orderId]);

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setFeedback(null);
    try { await action(); }
    catch (error) { setFeedback({text: errorText(error, copy), error: true}); }
    finally { locked.current = false; setBusy(false); }
  }
  function logoutOrLogin(action: "register" | "login" | "logout" | "demo", data?: FormData) {
    void run(async () => {
      const credentials = data ? { email: data.get("email"), password: data.get("password"), ...(action === "register" ? {name: data.get("name")} : {}) } : {};
      const result = await request<{user: User | null; confirmationRequired?: boolean}>("auth","POST",{action,...credentials});
      setAccount(result.user);
      setQuote(null);
      setAddress("");
      setCart([]);
      setOrders([]);
      quoteKey.current = "";
      paymentKeys.current.clear();
      if (result.confirmationRequired) {
        setFeedback({text: copy("Periksa email untuk mengonfirmasi akunmu.", "Check your email to confirm your account.")});
      } else if (result.user) {
        window.location.hash = backToProduct.current || "#koleksi";
      } else {
        window.location.hash = "#home";
      }
    });
  }
  function changeQuantity(skuId: string, quantity: number) {
    void run(async () => {
      const { items } = await request<{items: Line[]}>("cart","PATCH",{skuId,quantity});
      setCart(items);
      setQuote(null);
      setFeedback({text: copy("Keranjang diperbarui.", "Cart updated.")});
    });
  }
  function review(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      setQuote(null);
      const { quote: next } = await request<{quote: Quote}>("quote","POST",{address});
      quoteKey.current = crypto.randomUUID();
      setQuote(next);
    });
  }
  function confirmCheckout() {
    if (!quote) return;
    void run(async () => {
      let result;
      try {
        result = await request<{order: Order}>("orders","POST",{quoteId: quote.id}, quoteKey.current);
      } catch (error) {
        if (error instanceof StoreError && /STOCK|QUOTE|PRICE_CHANGED|CART_CHANGED/.test(error.code)) {
          setQuote(null); void loadCatalog();
        }
        throw error;
      }
      setQuote(null);
      setCart([]);
      setOrders(current => [result.order, ...current.filter(item => item.id !== result.order.id)]);
      window.location.hash = "#pesanan/" + result.order.id;
      void loadCatalog();
      // Another tab can add to the new cart while this order is created.
      try {
        const {items} = await request<{items: Line[]}>("cart");
        setCart(items);
      } catch {
        setFeedback({text: copy("Pesanan dibuat. Keranjang belum bisa dimuat ulang.", "Order placed. The cart could not be refreshed."), error: true});
      }
    });
  }
  function chooseOutcome(order: Order, outcome: Outcome) {
    const action = [order.id, order.paymentAttemptId ?? "new", outcome].join(":");
    let key = paymentKeys.current.get(action);
    if (!key) { key = crypto.randomUUID(); paymentKeys.current.set(action, key); }
    void run(async () => {
      ++orderSequence.current;
      const data = order.paymentStatus === "pending" && order.paymentAttemptId
        ? {outcome, attemptId: order.paymentAttemptId} : {outcome};
      const {order: changed} = await request<{order: Order}>("orders/" + encodeURIComponent(order.id) + "/payment","POST",data,key);
      setOrders(current => current.map(item => item.id === changed.id ? changed : item));
      paymentKeys.current.delete(action);
      void loadCatalog();
    });
  }

  const product = products.find(entry => entry.id === productId);
  const order = orders.find(entry => entry.id === orderId);
  const needsAccount = ["keranjang", "checkout", "pesanan"].includes(route.path) || Boolean(orderId);
  const campaignProducts = collectionOrder.map(id => products.find(entry => entry.id === id)).filter((entry): entry is Product => Boolean(entry));
  const cartTotal = cart.reduce((total, line) => total + line.price * line.quantity, 0);
  const retryCatalog = <button className="button" type="button" onClick={() => { setCatalogLoading(true); void loadCatalog(); }}>{copy("Muat ulang katalog", "Reload the catalog")}</button>;
  let content: React.ReactNode = null;

  if (route.path === "akun") {
    content = sessionLoading ? <Empty>{copy("Memuat akun…", "Loading account…")}</Empty> : <LoginForm copy={copy} account={account} busy={busy} auth={logoutOrLogin} />;
  } else if (needsAccount && (sessionLoading || privateLoading || !account || privateError)) {
    content = <section className="stack">
      <Title>{route.path === "keranjang" ? copy("Keranjang", "Cart") : route.path === "checkout" ? "Checkout" : copy("Pesanan", "Orders")}</Title>
      {sessionLoading || privateLoading ? <Empty>{copy("Memuat data akun…", "Loading your account data…")}</Empty> : privateError ? <Empty>{privateError} <button type="button" className="button" onClick={() => account && setAccount({...account})}>{copy("Coba lagi", "Try again")}</button></Empty> :
        <><p>{copy("Masuk untuk melihat data akunmu.", "Sign in to see your account data.")}</p><p><a href="#akun" className="button primary">{copy("Masuk", "Sign in")}</a></p></>}
    </section>;
  } else if (route.path === "koleksi" || productId) {
    content = catalogLoading ? <Empty>{copy("Memuat katalog…", "Loading the catalog…")}</Empty> : catalogError ? <Empty>{catalogError} {retryCatalog}</Empty> :
      productId ? product ? <ProductView key={product.id + route.color} product={product} startingColor={route.color} copy={copy} english={english} money={money} account={account} busy={busy} add={skuId => changeQuantity(skuId, (cart.find(item => item.skuId === skuId)?.quantity ?? 0) + 1)} /> :
        <section className="stack"><Title>{copy("Produk tidak ditemukan", "Product not found")}</Title><a href="#koleksi" className="link">{copy("Kembali ke katalog", "Back to catalog")}</a></section> :
        <Catalog products={products} copy={copy} english={english} money={money} />;
  } else if (route.path === "keranjang") {
    content = <section className="stack">
      <Title>{copy("Keranjang", "Cart")}</Title>
      {!cart.length ? <Empty>{copy("Keranjangmu kosong.", "Your cart is empty.")} <a href="#koleksi">{copy("Lihat koleksi", "Explore the collection")}</a></Empty> :
        <div className="flow-grid">
          <Lines lines={cart} english={english} money={money} copy={copy} busy={busy} change={changeQuantity} />
          <aside className="stack"><p>Subtotal <strong>{money(cartTotal)}</strong></p><p className="muted">{copy("Ongkir ditampilkan di checkout.", "Shipping is shown at checkout.")}</p>
            <a href="#checkout" className="button primary">{copy("Lanjut ke checkout", "Continue to checkout")}</a>
          </aside>
        </div>}
    </section>;
  } else if (route.path === "checkout") {
    content = <section className="stack">
      <Title>Checkout</Title>
      {!cart.length && !quote ? <Empty>{copy("Keranjangmu kosong.", "Your cart is empty.")} <a href="#koleksi">{copy("Lihat koleksi", "Explore the collection")}</a></Empty> :
        <div className="flow-grid">
          <Lines lines={quote?.lines ?? cart} english={english} money={money} copy={copy} />
          <aside className="stack">
            {!quote ? <form className="stack yb-form" onSubmit={review}>
              <label>{copy("Alamat pengiriman", "Shipping address")}<textarea value={address} onChange={event => setAddress(event.target.value)} autoComplete="off" placeholder={copy("Contoh: Jalan Melati 10, Jakarta", "Example: 10 Jalan Melati, Jakarta")} required minLength={8} maxLength={500} rows={4} /></label>
              <button className="button primary" type="submit" disabled={busy}>{copy("Tinjau pesanan", "Review order")}</button>
            </form> : <>
              <h2>{copy("Ringkasan pesanan", "Order summary")}</h2>
              <Totals value={quote} money={money} copy={copy} />
              <p>{quote.address}</p>
              <p className="muted">{copy("Ringkasan berlaku hingga ", "Quote valid until ")}{formatDeadline(quote.expiresAt, english)}.</p>
              <button className="button primary" type="button" disabled={busy} onClick={confirmCheckout}>{copy("Konfirmasi pesanan", "Confirm order")}</button>
              <button className="button" type="button" disabled={busy} onClick={() => setQuote(null)}>{copy("Ubah alamat", "Edit address")}</button>
            </>}
          </aside>
        </div>}
    </section>;
  } else if (route.path === "pesanan") {
    content = <section className="stack">
      <Title>{copy("Pesanan", "Orders")}</Title>
      {orders.length ? <ul className="yb-order-list">{orders.map(item => <li key={item.id}><a href={"#pesanan/" + item.id}><strong>{item.id}</strong><span>{orderStatus(item, copy)} · {money(item.total)}</span></a></li>)}</ul>
        : <Empty>{copy("Belum ada pesanan.", "You have no orders yet.")}</Empty>}
    </section>;
  } else if (orderId) {
    content = order ? <section className="stack">
      <a href="#pesanan" className="link">{copy("Semua pesanan", "All orders")}</a>
      <Title>{copy("Detail pesanan", "Order details")}</Title>
      <p><strong>{orderStatus(order, copy)}</strong> · {order.id}</p>
      {order.shippingStatus === "shipped" && <p>{copy("Pembayaran sudah diterima.", "Payment has been received.")}</p>}
      <div className="flow-grid">
        <Lines lines={order.lines} english={english} money={money} copy={copy} />
        <aside className="stack">
          <Totals value={order} money={money} copy={copy} />
          <div><h3>{copy("Pengiriman", "Shipping")}</h3><p>{order.address}</p>
            {order.trackingNumber && <p>{copy("Nomor resi", "Tracking number")} · <strong>{order.trackingNumber}</strong></p>}
          </div>
          {order.status === "pending_payment" && <>
            <p className="muted">{copy("Tenggat pembayaran", "Payment deadline")} · {formatDeadline(order.expiresAt, english)}</p>
            <h3>{copy("Pembayaran simulasi", "Simulated payment")}</h3>
            <div className="actions">
              <button className="button primary" type="button" disabled={busy} onClick={() => chooseOutcome(order, "succeeded")}>{copy("Simulasikan berhasil", "Simulate success")}</button>
              <button className="button" type="button" disabled={busy} onClick={() => chooseOutcome(order, "failed")}>{copy("Simulasikan gagal", "Simulate failure")}</button>
              {order.paymentStatus !== "pending" && <button className="button" type="button" disabled={busy} onClick={() => chooseOutcome(order, "pending")}>{copy("Simulasikan diperiksa", "Simulate pending")}</button>}
            </div>
          </>}
          <a className="button" href="#koleksi">{copy("Lanjut belanja", "Continue shopping")}</a>
        </aside>
      </div>
    </section> : <section className="stack"><Title>{copy("Detail pesanan", "Order details")}</Title><Empty>{feedback?.error ? feedback.text : copy("Memuat pesanan…", "Loading order…")}</Empty><a className="link" href="#pesanan">{copy("Semua pesanan", "All orders")}</a></section>;
  } else if (!home) {
    content = <section className="stack"><Title>{copy("Halaman tidak ditemukan", "Page not found")}</Title><a className="link" href="#home">{copy("Kembali ke beranda", "Back to home")}</a></section>;
  }

  return <>
    <header className="masthead">
      <div className="wrap">
        <a className="wordmark" href="#home" aria-label="YOURBRAND">YOURBRAND<span>.</span></a>
        <nav aria-label={copy("Navigasi toko", "Store navigation")}>
          <a href="#koleksi" aria-current={route.path === "koleksi" ? "page" : undefined}>{copy("Katalog", "Catalog")}</a>
          <a href="#pesanan" aria-current={route.path === "pesanan" || orderId ? "page" : undefined}>{copy("Pesanan", "Orders")}</a>
          <a href="#akun" aria-current={route.path === "akun" ? "page" : undefined}>{account ? copy("Akun", "Account") : copy("Masuk", "Sign in")}</a>
        </nav>
        <div className="header-tools">
          <div className="languages" aria-label={copy("Pilihan bahasa", "Language")} role="group">
            <button type="button" aria-label="Bahasa Indonesia" aria-pressed={!english} onClick={() => setEnglish(false)}>ID</button>
            <button type="button" aria-label="English" aria-pressed={english} onClick={() => setEnglish(true)}>EN</button>
          </div>
          <a className="cart-link" href="#keranjang" aria-current={route.path === "keranjang" ? "page" : undefined}>{copy("Keranjang", "Cart")} <span className="cart-count">{cart.reduce((sum, line) => sum + line.quantity, 0)}</span></a>
        </div>
      </div>
    </header>
    <main>
      <Campaign english={english} hidden={!home} notice={
        catalogLoading ? <Empty>{copy("Memuat katalog…", "Loading the catalog…")}</Empty> : catalogError ? <Empty>{catalogError} {retryCatalog}</Empty> : null
      }>
        {campaignProducts.map(product => {
          const color = visual.get(product.id)?.colors.find(item => item.photo === product.photo)?.name;
          const name = nameFor(product, english);
          return <li key={product.id} className="mit-card" data-card="" data-product-id={product.id} data-kind={english ? categoryNames[product.category] ?? product.category : product.category}>
            <a href={productHref(product.id, color)}>
              <span className="mit-art"><img src={"/assets/yourbrand/molten-collection/tile-" + product.photo + ".png"} alt="" width={512} height={512} /></span>
              <span className="mit-meta"><strong>{name}</strong><span className="money">{money(product.price)}</span></span>
            </a>
          </li>;
        })}
      </Campaign>
      {!home && <div className="wrap page">{content}</div>}
      {feedback && <div className={"yb-feedback" + (feedback.error ? " is-error" : "")} role={feedback.error ? "alert" : "status"}>
        <p>{feedback.text}</p><button type="button" className="text-button" onClick={() => setFeedback(null)} aria-label={copy("Tutup pesan", "Dismiss message")}>×</button>
      </div>}
    </main>
    <StoreFooter english={english} rateDate={exchangeRate.date} />
    <Script src="/molten-ink.js" strategy="afterInteractive" />
  </>;
}
