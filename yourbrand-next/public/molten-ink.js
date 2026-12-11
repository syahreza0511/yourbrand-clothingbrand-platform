/*
MIT License

Copyright (c) 2026 Kedhareswer Naidu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
const T = {
  dot: [0.0, 0.28],
  split: [0.3, 0.8],
  markYellow: [0.82, 1.0],
  markOut: [1.05, 1.35],
  field: [1.2, 2.25],
  flood: [1.95, 2.45],
  loaderOut: [2.35, 2.75],
  heroIn: 2.4,
  scriptWrite: [2.75, 3.6],
  swoosh: [2.7, 3.9],
  gadgetIn: [2.9, 3.5],
}
const LOADER_END = T.loaderOut[1]

const clamp01 = (x        ) => (x < 0 ? 0 : x > 1 ? 1 : x)
const span = (t        , ab          ) => clamp01((t - ab[0]) / (ab[1] - ab[0]))
const easeOut3 = (x        ) => 1 - Math.pow(1 - x, 3)
const easeInOut3 = (x        ) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)

/** Point on the intro ink swoosh (0..1): x as a fraction of the hero width, y in name heights from the top of the name (0 = top, 1 = bottom), so it tracks the letters at any aspect ratio: it leaves the hanging drop, sweeps right across the script, loops back left through the middle of the name and leaves at the left edge. */
function swooshAt(u        ) {
  const P = [
    [0.3, 0.08],
    [0.55, 0.42],
    [0.86, 0.58],
    [0.76, 0.96],
    [0.46, 0.69],
    [0.2, 0.58],
    [0.03, 0.85],
  ]
  const s = clamp01(u) * (P.length - 1)
  const i = Math.min(P.length - 2, Math.floor(s))
  const f = s - i
  const p0 = P[Math.max(0, i - 1)]
  const p1 = P[i]
  const p2 = P[i + 1]
  const p3 = P[Math.min(P.length - 1, i + 2)]
  // Catmull-Rom through the control points
  const cr = (a        , b        , c        , d        ) =>
    0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f)
  return [cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]
}

/** Trail radius multiplier after `age` seconds: ink thins, then dries. */
function inkLife(age        , hold        ) {
  if (age < hold) return 1
  // keep full width, then shrink fast: neighbours are close in age, so the stroke
  // retracts from its start with a short tapered tip instead of beading along its length
  const k = (age - hold) / 0.3
  return k >= 1 ? 0 : 1 - k * k
}
// #endregion

// ---------------------------------------------------------------------------
// WebGL: one metaball renderer, three modes.

const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"

const INK_FRAG = [
  "precision highp float;",
  "uniform vec2 uRes;uniform float uDpr;uniform vec3 uPts[64];uniform int uCount;uniform float uTime;",
  "uniform vec3 uInk;uniform int uMode;uniform sampler2D uTex;uniform float uHasTex;",
  "float field(vec2 q){float f=0.;for(int i=0;i<64;i++){if(i>=uCount)break;vec3 b=uPts[i];vec2 d=q-b.xy;float k=clamp(1.-dot(d,d)/(4.*b.z*b.z+.001),0.,1.);f+=2.37*k*k*k;}return f;}",
  "void main(){",
  " vec2 q=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;",
  " float f=field(q);",
  " float w=fwidth(f)*1.2+0.02;",
  " float a=smoothstep(1.-w,1.+w,f);",
  " vec2 uv=gl_FragCoord.xy/uRes;",
  " vec4 tex=uHasTex>0.5?texture2D(uTex,uv):vec4(0.);",
  " vec3 col;",
  " if(uMode==1){",
  // reveal: the tiles inside, a dark rim just inside the edge offset down-left
  "  float fs=field(q+vec2(26.,-30.));",
  "  float rim=1.-smoothstep(1.,1.6,fs);",
  "  col=mix(tex.rgb,vec3(0.05),rim*0.92);",
  "  a*=tex.a;",
  " }else{",
  // ink: flat ink, but where it crosses the text it turns to thin-film chrome
  "  vec3 irid=0.55+0.45*cos(6.2832*(f*0.22+q.x*0.0016-q.y*0.001+uTime*0.12+vec3(0.,0.33,0.67)));",
  "  float edge=1.-smoothstep(1.,2.4,f);",
  "  vec3 chrome=mix(vec3(.97,.97,.95),mix(vec3(.63,.66,.55),irid,.40),.18+.82*edge);",
  "  col=mix(uInk,chrome,tex.a);",
  " }",
  " gl_FragColor=vec4(col*a,a);",
  "}",
].join("\n")

// Loader: an X mark of five dots, then a 45-degree dot field that grows out of
// the centre, melts into stripes and floods yellow. The background is navy.
const LOADER_FRAG = [
  "precision highp float;",
  "uniform vec2 uRes;uniform float uDpr;uniform float uT;",
  "float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}",
  "float cl(float x){return clamp(x,0.,1.);}",
  "float sp(float t,float a,float b){return cl((t-a)/(b-a));}",
  "float eo(float x){return 1.-pow(1.-x,3.);}",
  "float markSdf(vec2 q,float t){",
  " float grow=eo(sp(t,0.,.28));float sp2=eo(sp(t,.3,.8));",
  " float r=7.*grow+2.*sp2;float d=length(q)-r*(1.-sp2*.25);",
  " float s=14.*sp2;",
  " for(int i=0;i<4;i++){float a=.7854+1.5708*float(i);vec2 c=vec2(cos(a),sin(a))*s;d=smin(d,length(q-c)-r*.8,8.*sp2+.01);}",
  " return d;}",
  "float fieldSdf(vec2 q,float t,float maxD){",
  " float g=34.;mat2 R=mat2(.7071,-.7071,.7071,.7071);vec2 p=R*q;",
  " vec2 cell=floor(p/g);float d=1e5;",
  " float front=eo(sp(t,1.2,2.25))*maxD*1.15;float flood=sp(t,1.95,2.45);",
  // dots in one diagonal row melt together first (wavy stripes), rows only join in the flood
  " for(int j=-1;j<=1;j++){float dr=1e5;float kr=.01;",
  "  for(int i=-1;i<=1;i++){",
  "   vec2 c=(cell+vec2(float(i),float(j))+.5)*g;vec2 cw=c*R;float D=length(cw);",
  "   float on=cl((front-D)/(maxD*.12));",
  "   float core=cl(1.-D/(maxD*.6))*cl((t-1.4)/.55);",
  "   float r=g*(.13*on+.27*core*on)+g*1.2*flood*flood;",
  "   if(on<=0.)continue;",
  "   kr=max(kr,g*.55*core+g*.9*flood);",
  "   dr=smin(dr,length(p-c)-r,g*.55*core+g*.9*flood+.01);",
  "  }",
  "  d=smin(d,dr,g*.9*flood+.01);",
  " }",
  " return d;}",
  "void main(){",
  " vec2 q=(vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr)-(uRes/uDpr)*vec2(.5,.5);",
  " float maxD=length(uRes/uDpr)*.5;",
  " vec3 navy=mix(vec3(.09,.094,.086),vec3(.18,.202,.125),cl(.5-q.y/(uRes.y/uDpr)+.2));",
  " vec3 yel=vec3(.941,.914,.855);",
  " float t=uT;vec3 col=navy;",
  // the mark
  " float md=markSdf(q,t);float mA=(1.-smoothstep(-.8,.8,md))*(1.-sp(t,1.05,1.35));",
  " vec3 mCol=mix(vec3(1.),yel,sp(t,.82,1.));col=mix(col,mCol,mA);",
  // the field, with a small colour split at its edges
  " float fa=1.-smoothstep(-.8,.8,fieldSdf(q,t,maxD));",
  " float fr=1.-smoothstep(-.8,.8,fieldSdf(q+vec2(1.6,0.),t,maxD));",
  " float fb=1.-smoothstep(-.8,.8,fieldSdf(q-vec2(1.6,0.),t,maxD));",
  " float toY=sp(t,1.8,2.3);",
  " vec3 dotCol=mix(vec3(1.),yel,toY);",
  " vec3 fcol=vec3(mix(col.r,dotCol.r,fr),mix(col.g,dotCol.g,fa),mix(col.b,dotCol.b,fb));",
  " col=fcol;",
  " gl_FragColor=vec4(col,1.);",
  "}",
].join("\n")



function makeGl(canvas                   , frag        )            {
  // a lost or blocked context paints the canvas white, so a canvas without working GL hides itself
  const off = () => {
    canvas.style.display = "none"
    return null
  }
  canvas.addEventListener("webglcontextlost", off)
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false })
  if (!gl || gl.isContextLost()) return off()
  gl.getExtension("OES_standard_derivatives")
  const sh = (type        , src        ) => {
    const s = gl.createShader(type)
    if (!s) return null
    gl.shaderSource(s, src)
    gl.compileShader(s)
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null
  }
  const fragSrc = "#extension GL_OES_standard_derivatives : enable\n" + frag
  const vs = sh(gl.VERTEX_SHADER, VERT)
  const fs = sh(gl.FRAGMENT_SHADER, fragSrc)
  if (!vs || !fs) return off()
  const prog = gl.createProgram()
  if (!prog) return off()
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return off()
  gl.useProgram(prog)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, "p")
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const cache                                              = {}
  const u = (n        ) => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(prog, n)))
  return { gl, prog, u, tex: null }
}

function uploadTex(g    , src                   ) {
  const { gl } = g
  if (!g.tex) g.tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, g.tex)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
}

;


(() => {
const root = document.getElementById("home-campaign")
const motion = matchMedia("(prefers-reduced-motion: reduce)")
const hero = document.getElementById("hero")
const TILES = ["#78804A", "#DAD5BE", "#A3A97C", "#171816"]
const DARK_PRODUCT_TILES = {
  rute: "#EAE0C7",
  arus: "#B2B88B",
  lapis: "#969D6E",
  sumbu: "#E9DFC8",
  jejak: "#BBC098",
  sela: "#E2DBC4",
  lintas: "#B2B88B",
  teduh: "#535A3F"
}
let still = motion.matches
let skip = still
let t0 = -1
const now = () => performance.now() / 1000
const clock = () => (skip ? 99 : Math.max(0, now() - t0))
const heroNode = document.querySelector("#hero")
const masthead = document.querySelector(".masthead")
const headerPointer = matchMedia("(width > 45rem) and (hover: hover) and (pointer: fine)")
const loaderNode = document.querySelector("#molten-loader")
const loaderCanvasNode = document.querySelector("#molten-loader-canvas")
const inkNode = document.querySelector("#molten-ink")
const nameNode = document.querySelector("#molten-name")
const gadgetNode = document.querySelector("#molten-gadget")
const reelNode = document.querySelector("#molten-reel")
const reelCardNode = document.querySelector("#molten-reel-card")
const reelImgNode = document.querySelector("#molten-reel-image")
const aboutNode = document.querySelector("#molten-about")
const edgeNode = document.querySelector("#molten-edge")
const worksNode = document.querySelector("#padu-padan")
const worksCanvasNode = document.querySelector("#molten-works-canvas")
const footNode = document.querySelector("#molten-footer")
const footCanvasNode = document.querySelector("#molten-footer-canvas")
const signNode = document.querySelector("#molten-sign")
t0 = now()
motion.addEventListener("change", () => {
  still = motion.matches
  loaderNode.hidden = true
  skip = true
  if (!still) return
  for (const el of [gadgetNode, reelCardNode, reelImgNode, aboutNode.querySelector("[data-line]") ]) el.removeAttribute("style")
  edgeNode.setAttribute("d", "M0,88 C25,12 75,12 100,88 L100,101 L0,101 Z")
})
    // ---- loader ----
    const loaderEl = loaderNode
    const lc = loaderCanvasNode
    const lg = !skip && lc ? makeGl(lc, LOADER_FRAG) : null
    skip = !lg
    if (lg && loaderEl) loaderEl.hidden = false

    // ---- ink renderers ----
    const inkGl = inkNode ? makeGl(inkNode, INK_FRAG) : null
    const worksGl = worksCanvasNode ? makeGl(worksCanvasNode, INK_FRAG) : null
    const worksGridGl = worksGl ? { ...worksGl, tex: null } : null
    const worksGrid = document.getElementById("molten-grid")
    const footGl = footCanvasNode ? makeGl(footCanvasNode, INK_FRAG) : null
    const dpr = 1

    const sizeCanvas = (c                          , box                    ) => {
      if (!c || !box) return { w: 1, h: 1 }
      const r = box.getBoundingClientRect()
      const w = Math.max(1, Math.round(r.width))
      const h = Math.max(1, Math.round(r.height))
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
      }
      return { w, h }
    }

    // masks and tiles are painted to 2D canvases and uploaded as textures
    const paintWordmark = (g           , canvas                   , image                  , area             ) => {
      if (!g || !image.naturalWidth || area.getBoundingClientRect().width < 1) return
      const mask = document.createElement("canvas")
      mask.width = canvas.width
      mask.height = canvas.height
      const ctx = mask.getContext("2d")
      if (!ctx) return
      const box = area.getBoundingClientRect()
      const rect = image.getBoundingClientRect()
      ctx.drawImage(image, rect.left - box.left, rect.top - box.top, rect.width, rect.height)
      uploadTex(g, mask)
    }
    const paintTiles = () => {
      const sec = worksNode
      const cv = worksCanvasNode
      if (!worksGl || !sec || !cv) return
      const c = document.createElement("canvas")
      c.width = cv.width
      c.height = cv.height
      const x = c.getContext("2d")
      if (!x || sec.getBoundingClientRect().width < 1) return
      const o = sec.getBoundingClientRect()
      x.scale(dpr, dpr)
      const cards = Array.from(worksGrid.querySelectorAll("[data-card]"))
      const gridBounds = worksGrid.getBoundingClientRect()
      const columns = new Set([Math.round(gridBounds.left - o.left)])
      const rows = new Set([Math.round(gridBounds.top - o.top)])
      cards.forEach((el, i) => {
        const r = el.getBoundingClientRect()
        const left = r.left - o.left
        const top = r.top - o.top
        columns.add(Math.round(r.right - o.left - 1))
        rows.add(Math.round(r.bottom - o.top - 1))
        const bottom = el.querySelector(".mit-meta").getBoundingClientRect().top - o.top
        const height = bottom - top
        const w = { tile: DARK_PRODUCT_TILES[el.dataset.productId] ?? TILES[i % TILES.length], title: el.dataset.kind }
        x.fillStyle = (w && w.tile) || TILES[i % TILES.length]
        x.fillRect(left, top, r.width + 1, height)
        const tile = (w && w.tile) || TILES[i % TILES.length]
        const ink = tile === "#171816" ? "#F0E9DA" : "#171816"
        x.save()
        x.beginPath()
        x.rect(left, top, r.width + 1, height)
        x.clip()
        x.fillStyle = ink.toLowerCase() === tile.toLowerCase() ? "#0d0d0d" : ink
        x.font = "800 " + Math.round(r.width * 0.13) + "px 'Inter Tight', system-ui, sans-serif"
        x.textBaseline = "middle"
        x.fillText((w && w.title) || "", left - r.width * 0.04, top + height * .5)
        // End the reveal before the name and price, where the paper stays readable.
        const fade = x.createLinearGradient(0, bottom - 18, 0, bottom)
        fade.addColorStop(0, "black")
        fade.addColorStop(1, "transparent")
        x.globalCompositeOperation = "destination-in"
        x.fillStyle = fade
        x.fillRect(left, top, r.width + 1, height)
        x.restore()
      })
      uploadTex(worksGl, c)

      // The same blob reveals these dividers, so lines follow its actual contour.
      x.fillStyle = "#17181680"
      const gridX = gridBounds.left - o.left
      const gridY = gridBounds.top - o.top
      for (const left of columns) x.fillRect(left, gridY, 1, gridBounds.height)
      for (const top of rows) x.fillRect(gridX, top, gridBounds.width, 1)
      uploadTex(worksGridGl, c)
    }

    let heroBox = { w: 1, h: 1 }
    let nameBox = { top: 1, h: 1 }
    let worksBox = { w: 1, h: 1 }
    let footBox = { w: 1, h: 1 }
    const layout = () => {
      if (root.hidden) return
      const joinInk = !still && headerPointer.matches && inkGl && !inkGl.gl.isContextLost()
      heroNode.toggleAttribute("data-ink-span", Boolean(joinInk))
      heroNode.style.setProperty("--ink-header-height", masthead.getBoundingClientRect().height + "px")
      heroBox = sizeCanvas(inkNode, inkGl && !inkGl.gl.isContextLost() ? inkNode : hero)
      const nr = nameNode.getBoundingClientRect()
      nameBox = { top: nr.top - inkNode.getBoundingClientRect().top, h: Math.max(1, nr.height) }
      sizeCanvas(lc, hero)
      worksBox = sizeCanvas(worksCanvasNode, worksNode)
      footBox = sizeCanvas(footCanvasNode, footNode)
      paintWordmark(inkGl, inkNode, nameNode, inkNode)
      paintWordmark(footGl, footCanvasNode, signNode, footNode)
      paintTiles()
    }
    layout()
    Promise.allSettled([nameNode.decode(), signNode.decode(), document.fonts.ready]).then(layout)
    new MutationObserver(layout).observe(document.getElementById("molten-grid") , { childList: true })
    const ro = new ResizeObserver(() => layout())
    ro.observe(root)
    ro.observe(masthead)
    headerPointer.addEventListener("change", layout)
    motion.addEventListener("change", layout)
    inkNode.addEventListener("webglcontextlost", layout)

    // ---- pointer ----
    let px = -1e4
    let py = -1e4
    let lastPx = -1e4
    let lastPy = -1e4
    let mousePointer = false
    const onMove = (e) => {
      px = e.clientX
      py = e.clientY
      mousePointer = e.pointerType === "mouse"
    }
    window.addEventListener("pointermove", onMove, { passive: true })
    document.documentElement.addEventListener("pointerleave", () => { mousePointer = false })

    // ---- trails ----
    const heroTrail         = []
    const footTrail         = []
    const pushTrail = (trail        , x        , y        , r        , hold        , born = now()) => {
      trail.push({ x, y, r, born, hold })
      if (trail.length > 50) trail.shift()
    }
    // the works blob: a short chain that follows a target with lag
    const chain = Array.from({ length: 9 }, () => ({ x: 0, y: 0 }))
    let chainInit = false

    const pts = new Float32Array(64 * 3)
    const draw = (g           , box                          , blobs                                       , mode        , ink          , t        ) => {
      if (!g) return
      const { gl } = g
      gl.viewport(0, 0, gl.canvas.width, gl.canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      const n = Math.min(64, blobs.length)
      pts.fill(0)
      for (let i = 0; i < n; i++) {
        pts[i * 3] = blobs[i].x
        pts[i * 3 + 1] = blobs[i].y
        pts[i * 3 + 2] = blobs[i].r
      }
      gl.uniform2f(g.u("uRes"), gl.canvas.width, gl.canvas.height)
      gl.uniform1f(g.u("uDpr"), dpr)
      gl.uniform3fv(g.u("uPts"), pts)
      gl.uniform1i(g.u("uCount"), n)
      gl.uniform1f(g.u("uTime"), t)
      gl.uniform3f(g.u("uInk"), ink[0], ink[1], ink[2])
      gl.uniform1i(g.u("uMode"), mode)
      gl.uniform1f(g.u("uHasTex"), g.tex ? 1 : 0)
      if (g.tex) {
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, g.tex)
        gl.uniform1i(g.u("uTex"), 0)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }

    const inView = (el                ) => {
      if (!el) return false
      const r = el.getBoundingClientRect()
      return r.bottom > -50 && r.top < window.innerHeight + 50
    }

    let wander = 0
    let swooshU = 0
    const frame = () => {
      requestAnimationFrame(frame)
      let headerConnected = false
      if (!root.hidden && !still && heroNode.hasAttribute("data-ink-span") && !inkGl.gl.isContextLost()) {
        const heroBounds = heroNode.getBoundingClientRect()
        const headerBottom = masthead.getBoundingClientRect().bottom
        headerConnected = heroBounds.top <= headerBottom + 1 && heroBounds.bottom > headerBottom
      }
      masthead.toggleAttribute("data-ink-connected", headerConnected)
      if (root.hidden || still) return
      const t = clock()
      const tn = now()
      const vh = window.innerHeight

      // loader
      if (lg && loaderEl) {
        if (t < LOADER_END + 0.05) {
          const g = lg.gl
          g.viewport(0, 0, g.canvas.width, g.canvas.height)
          g.uniform2f(lg.u("uRes"), g.canvas.width, g.canvas.height)
          g.uniform1f(lg.u("uDpr"), dpr)
          g.uniform1f(lg.u("uT"), t)
          g.drawArrays(g.TRIANGLES, 0, 3)
          loaderEl.style.opacity = String(1 - easeOut3(span(t, T.loaderOut)))
        } else loaderEl.hidden = true
      }

      // hero entrance
      const gd = gadgetNode
      if (gd) {
        const k = still ? 1 : easeOut3(span(t, T.gadgetIn))
        const bob = still ? 0 : Math.sin(tn * 1.3) * 6
        gd.style.opacity = k.toFixed(3)
        gd.style.transform = "translate(-50%,calc(-50% + " + ((1 - k) * 40 + bob).toFixed(1) + "px)) rotate(" + (still ? 0 : Math.sin(tn * 0.7) * 2.5).toFixed(2) + "deg)"
      }

      // hero ink: a hanging drop over the wordmark, the scripted swoosh, then the pointer
      if (inkGl && inView(hero)) {
        const hr = inkNode.getBoundingClientRect()
        const blobs                                        = []
        // ink scales with the letters it crosses
        const unit = Math.max(.48, nameBox.h / 180)
        if (!still && t >= T.heroIn && t < T.swoosh[1] + 0.05) {
          // the drop: a fat blob that sags and wobbles above the name
          const dropK = easeOut3(span(t, [T.heroIn, T.heroIn + 0.5]))
          // a tadpole: a fat head over the name, its tail thinning up and to the right
          // fourteen close blobs so the thin tail stays one piece instead of beading
          for (let j = 0; j < 14; j++) {
            const u = j / 13
            const wob = Math.sin(tn * 1.7 - u * 4) * 6 * (1 - u)
            blobs.push({ x: heroBox.w * (0.3 + 0.14 * u) + wob, y: nameBox.top + nameBox.h * (0.04 - 0.38 * u + 0.11 * u * u) + Math.sin(tn * 2.1 - u * 3) * 3 * u, r: Math.max(14, 42 * (1 - u)) * unit * dropK })
          }
          // the swoosh lays a trail behind its head
          if (t < T.swoosh[1] + 0.05) {
            // walk the path from where the head was last frame, laying a blob
            // every few pixels so a fast stroke stays one continuous stroke
            const u = easeInOut3(span(t, T.swoosh))
            const step = 38 * unit
            while (swooshU < u) {
              const p = swooshAt(swooshU)
              const hx = p[0] * heroBox.w
              const hy = nameBox.top + p[1] * nameBox.h
              const last = heroTrail[heroTrail.length - 1]
              if (!last || Math.hypot(last.x - hx, last.y - hy) >= step) pushTrail(heroTrail, hx, hy, 31 * unit * (0.88 + 0.2 * Math.sin(swooshU * 9)), 1.2, tn - (t - T.swoosh[0]) + swooshU * 1.6)
              swooshU += 0.004
            }
          }
        }
        // pointer over the hero
        const lx = px - hr.left
        const ly = py - hr.top
        if (!still && t > T.heroIn + 0.4 && lx > 0 && ly > 0 && lx < heroBox.w && ly < heroBox.h) {
          const d = Math.hypot(px - lastPx, py - lastPy)
          if (d > 14) {
            const speed = Math.min(1, d / 60)
            const steps = lastPx < -1e3 ? 1 : Math.min(6, Math.ceil(d / 22))
            for (let s2 = 1; s2 <= steps; s2++) {
              const f = s2 / steps
              pushTrail(heroTrail, lastPx < -1e3 ? lx : lx - (px - lastPx) * (1 - f), lastPx < -1e3 ? ly : ly - (py - lastPy) * (1 - f), (20 + 12 * speed) * unit, 0.35)
            }
            lastPx = px
            lastPy = py
          }
        }
        for (let i = heroTrail.length - 1; i >= 0; i--) {
          const b = heroTrail[i]
          const k = inkLife(tn - b.born, b.hold)
          if (k <= 0) {
            heroTrail.splice(i, 1)
            continue
          }
          blobs.push({ x: b.x, y: b.y + (1 - k) * 18 * unit, r: b.r * Math.sqrt(k) })
        }
        draw(inkGl, heroBox, blobs.slice(-64), 0, [.09, .094, .086], tn)
      }

      // showreel: the panel grows from an inset card to full bleed
      const reel = reelNode
      const card = reelCardNode
      if (reel && card) {
        const r = reel.getBoundingClientRect()
        const k = easeInOut3(clamp01(-r.top / (vh * 0.7)))
        reel.style.setProperty("--reel-progress", k.toFixed(3))
        const ix = (1 - k) * 12
        const iy = (1 - k) * 18
        card.style.clipPath = "inset(" + iy.toFixed(2) + "% " + ix.toFixed(2) + "% 0% " + ix.toFixed(2) + "%)"
        const im = reelImgNode
        if (im) im.style.transform = "translate(-50%,-50%) scale(" + (1.14 - k * 0.1 + (still ? 0 : Math.sin(tn * 0.5) * 0.02)).toFixed(4) + ")"
      }

      // manifesto: the yellow edge bulges with the scroll, lines rise in
      const about = aboutNode
      if (about) {
        const r = about.getBoundingClientRect()
        const k = clamp01((vh - r.top) / (vh * 0.9))
        const edge = edgeNode
        if (edge) {
          const bulge = (1 - k) * 100
          edge.setAttribute("d", "M0," + bulge.toFixed(1) + " C25," + (bulge * 0.15).toFixed(1) + " 75," + (bulge * 0.15).toFixed(1) + " 100," + bulge.toFixed(1) + " L100,101 L0,101 Z")
        }
        const line = about.querySelector             ("[data-line]")
        const reveal = easeOut3(clamp01((vh * .93 - r.top) / (vh * .36)))
        line.style.transform = "translateY(" + ((1 - reveal) * 42).toFixed(1) + "px)"
        line.style.opacity = String(.5 + reveal * .5)
      }

      // works: a liquid blob that follows the pointer, or wanders on its own
      const sec = worksNode
      if (worksGl && sec && inView(sec)) {
        const r = sec.getBoundingClientRect()
        const inside = px > r.left && px < r.right && py > r.top && py < r.bottom
        if (!still) wander += 0.004
        const tw = still ? 0 : tn
        const tx = inside ? px - r.left : worksBox.w * (0.5 + 0.36 * Math.sin(wander * 2.1))
        const ty = inside
          ? py - r.top
          : clamp01((vh * 0.5 - r.top) / Math.max(1, worksBox.h)) * worksBox.h + Math.sin(wander * 3.3) * worksBox.h * 0.08
        if (!chainInit) {
          chain.forEach((c) => ((c.x = tx), (c.y = ty)))
          chainInit = true
        }
        chain.forEach((c, i) => {
          const lead = i === 0 ? { x: tx, y: ty } : chain[i - 1]
          const k = still ? 1 : i === 0 ? 0.06 : 0.2
          c.x += (lead.x - c.x) * k
          c.y += (lead.y - c.y) * k
        })
        const base = Math.min(worksBox.w, 1400) * 0.155
        const blobs = chain.map((c, i) => ({ x: c.x, y: c.y, r: base * (1 - i * 0.08) * (1 + 0.12 * Math.sin(tw * 2.3 + i * 1.7)) }))
        // two droplets orbit the head so the edge keeps changing shape
        const head = chain[0]
        for (let j = 0; j < 2; j++) {
          const a2 = tw * (0.9 + j * 0.5) + j * 2.4
          blobs.push({ x: head.x + Math.cos(a2) * base * 0.75, y: head.y + Math.sin(a2) * base * 0.6, r: base * (0.42 - j * 0.08) })
        }
        const grid = worksGrid.getBoundingClientRect()
        const revealDividers = mousePointer && px >= grid.left && px < grid.right &&
          py >= Math.max(grid.top, masthead.getBoundingClientRect().bottom) && py < grid.bottom
        draw(revealDividers ? worksGridGl : worksGl, worksBox, blobs, 1, [0, 0, 0], tn)
      }

      // footer: yellow ink under the pointer, plus a drip that runs in when it arrives
      const foot = footNode
      if (footGl && foot && inView(foot)) {
        const r = foot.getBoundingClientRect()
        const lx = px - r.left
        const ly = py - r.top
        if (!still && lx > 0 && ly > 0 && lx < footBox.w && ly < footBox.h) {
          const d = Math.hypot(px - lastPx, py - lastPy)
          if (d > 14) {
            const steps = lastPx < -1e3 ? 1 : Math.min(6, Math.ceil(d / 24))
            for (let s2 = 1; s2 <= steps; s2++) {
              const f = s2 / steps
              pushTrail(footTrail, lastPx < -1e3 ? lx : lx - (px - lastPx) * (1 - f), lastPx < -1e3 ? ly : ly - (py - lastPy) * (1 - f), 26 + Math.min(1, d / 60) * 16, 0.6)
            }
            lastPx = px
            lastPy = py
          }
        }
        // the works blob pours down into the footer as it arrives, pools and spreads into a wide smear
        const blobs                                        = []
        const tw = still ? 0 : tn
        const enter = still ? 1 : clamp01((vh - r.top) / Math.max(1, Math.min(footBox.h, vh * 0.6)))
        const sx = Math.min(footBox.w * 0.8, Math.max(footBox.w * 0.2, chainInit ? chain[0].x : footBox.w * 0.5))
        const poolY = footBox.h * 0.36
        const p1 = clamp01(enter / 0.45)
        const p2 = easeOut3(clamp01((enter - 0.3) / 0.7))
        if (p1 > 0 && p2 < 0.85) {
          const len = p1 * poolY
          const sr = 14 + 12 * (1 - p2 / 0.85)
          for (let y = -20; y < len; y += sr * 1.2) blobs.push({ x: sx + Math.sin(y * 0.02 + tw * 2) * 4, y, r: sr })
        }
        if (p2 > 0) {
          const spread = 30 + p2 * footBox.w * 0.5
          const n = Math.min(40, Math.max(2, Math.ceil((2 * spread) / 34)))
          for (let j = 0; j <= n; j++) {
            const u = j / n
            const bx = sx - spread + u * 2 * spread + Math.sin(tw * 0.3) * 40
            const taper = Math.sin(Math.PI * u)
            blobs.push({ x: bx, y: poolY + Math.sin(bx * 0.008 + tw * 0.8) * 12 + (u - 0.5) * 30, r: (26 + 18 * taper) * (0.7 + 0.3 * p2) })
          }
        }
        const room = 64 - blobs.length
        for (let i = footTrail.length - 1; i >= 0; i--) {
          const b = footTrail[i]
          const k = inkLife(tn - b.born, b.hold)
          if (k <= 0) {
            footTrail.splice(i, 1)
            continue
          }
          if (footTrail.length - i <= room) blobs.push({ x: b.x, y: b.y + (1 - k) * 22, r: b.r * Math.sqrt(k) })
        }
        draw(footGl, footBox, blobs.slice(0, 64), 0, [.47, .50, .29], tn)
      }
    }
    requestAnimationFrame(frame)


})();
