const svg = (body: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice">${body}</svg>`)}`

const sky = (top: string, bottom: string) =>
  `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/>`

/** Gerçek video karelerine benzeyen, renkli yerel çizimler. */
export const STILLS = [
  // gün batımında dağlar
  svg(`${sky('#3a2a6e', '#ff8a4c')}<circle cx="220" cy="105" r="34" fill="#ffd34d"/><path d="M0 130l70-55 52 40 60-35 70 52 68-30v78H0z" fill="#5a2d63"/><path d="M0 160l90-35 70 30 80-25 80 30v20H0z" fill="#241a3d"/>`),
  // deniz
  svg(`${sky('#1f7ad1', '#a8e6ff')}<circle cx="70" cy="45" r="20" fill="#fff6c8"/><rect y="100" width="320" height="80" fill="#0e8f9e"/><path d="M0 125q40-14 80 0t80 0t80 0t80 0v55H0z" fill="#0a6b80"/><path d="M180 100l26-52v52z" fill="#fff"/><path d="M162 104h62l-12 12h-38z" fill="#d8453e"/>`),
  // gece şehri
  svg(`${sky('#0b0f33', '#5b2a86')}<g fill="#171a45"><rect x="10" y="70" width="46" height="110"/><rect x="64" y="40" width="38" height="140"/><rect x="112" y="90" width="54" height="90"/><rect x="176" y="55" width="42" height="125"/><rect x="228" y="80" width="36" height="100"/><rect x="272" y="35" width="40" height="145"/></g><g fill="#ffcf4a"><path d="M20 84h8v8h-8zM38 104h8v8h-8zM74 54h8v8h-8zM74 92h8v8h-8zM124 104h8v8h-8zM188 70h8v8h-8zM200 110h8v8h-8zM284 52h8v8h-8zM296 90h8v8h-8z"/></g><g fill="#41e0ff"><path d="M140 130h8v8h-8zM240 96h8v8h-8zM86 130h8v8h-8z"/></g><rect y="164" width="320" height="16" fill="#ff4f8b"/>`),
  // orman
  svg(`${sky('#bfe8b0', '#2f8f5b')}<path d="M40 30l34 90H6zM110 20l40 110H70zM200 40l34 90h-68zM272 14l44 120h-88z" fill="#1f6b45"/><path d="M0 120l60-10 90 24 80-18 90 14v50H0z" fill="#8a5a2b"/><path d="M150 180l14-58h12l34 58z" fill="#e8c07a"/>`),
  // konuşan kişi
  svg(`<rect width="320" height="180" fill="#c2533f"/><rect x="24" y="22" width="78" height="96" rx="6" fill="#f2b861"/><rect x="232" y="30" width="60" height="120" fill="#7a2f3a"/><circle cx="170" cy="78" r="38" fill="#f1c7a5"/><path d="M132 70q4-46 44-42t32 44q-30-6-40-24q-10 18-36 22z" fill="#3b2622"/><path d="M96 180q8-60 74-60t74 60z" fill="#24507a"/>`),
  // yemek
  svg(`<rect width="320" height="180" fill="#8c5a36"/><ellipse cx="160" cy="96" rx="104" ry="70" fill="#f4efe6"/><ellipse cx="160" cy="96" rx="74" ry="49" fill="#e8a33d"/><circle cx="134" cy="84" r="20" fill="#cf3b2e"/><circle cx="185" cy="108" r="22" fill="#cf3b2e"/><circle cx="178" cy="74" r="14" fill="#5b9a3c"/><circle cx="142" cy="114" r="12" fill="#5b9a3c"/><circle cx="286" cy="34" r="30" fill="#e8d35a"/>`),
  // uzay
  svg(`${sky('#050a1f', '#1d2b64')}<circle cx="232" cy="92" r="58" fill="#3f7fd4"/><path d="M190 60q30 6 36 30t40 14q-6 38-40 44q-10-30-40-28q-12-34 4-60z" fill="#4fbf85"/><circle cx="80" cy="62" r="18" fill="#cfd3e6"/><g fill="#fff"><circle cx="30" cy="30" r="1.6"/><circle cx="120" cy="24" r="1.2"/><circle cx="142" cy="140" r="1.8"/><circle cx="60" cy="120" r="1.2"/><circle cx="300" cy="22" r="1.5"/></g>`),
  // konser
  svg(`<rect width="320" height="180" fill="#26103f"/><path d="M60 0L10 180h90zM160 0l-60 180h120zM260 0l-40 180h90z" fill="#ff3ea5" opacity=".38"/><path d="M110 0L70 180h80zM220 0l-30 180h80z" fill="#22d3ee" opacity=".34"/><circle cx="160" cy="92" r="16" fill="#ffd166"/><path d="M140 150q4-40 20-40t20 40z" fill="#ffd166"/><path d="M0 180q14-42 28-12q14-38 30-4q18-36 34 0q16-34 32 2q18-40 36-2q14-34 32 0q18-38 36 2q16-36 32 0q18-30 30 0q12-26 30 14z" fill="#0d0618"/>`)
]

export const still = (i: number) => STILLS[i % STILLS.length]
