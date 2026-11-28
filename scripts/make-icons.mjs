// Генерация иконок приложения: золотые столбики и белая стрелка вверх на тёмно-зелёном фоне.
// Запуск: npm run icons  (результат — файлы в public/)
import sharp from 'sharp'
import { writeFile } from 'node:fs/promises'

/**
 * Иконка: тёмно-зелёный фон, золотые столбики и белая стрелка, растущая вверх.
 * scale < 1 уменьшает рисунок к центру (безопасная зона для apple-touch и maskable-иконок).
 */
function iconSvg({ rounded = false, scale = 1 } = {}) {
  const s = 512
  const t = (s * (1 - scale)) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="1024" height="1024">
  <rect width="${s}" height="${s}" rx="${rounded ? 112 : 0}" fill="#0F3D2E"/>
  <g transform="translate(${t} ${t}) scale(${scale})">
    <rect x="88"  y="350" width="64" height="52"  rx="14" fill="#E8B04B" opacity=".55"/>
    <rect x="176" y="296" width="64" height="106" rx="14" fill="#E8B04B" opacity=".7"/>
    <rect x="264" y="242" width="64" height="160" rx="14" fill="#E8B04B" opacity=".85"/>
    <rect x="352" y="188" width="64" height="214" rx="14" fill="#E8B04B"/>
    <path d="M92 300 L398 122" stroke="#F4F1EA" stroke-width="22" stroke-linecap="round" fill="none"/>
    <path d="M346 116 L404 119 L378 171" stroke="#F4F1EA" stroke-width="22" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  </g>
</svg>`
}

const out = (f) => new URL(`../public/${f}`, import.meta.url)
const png = (svg, size, file) => sharp(Buffer.from(svg)).resize(size, size).png().toFile(out(file).pathname)

const rounded = iconSvg({ rounded: true })

await writeFile(out('logo.svg'), rounded)
await Promise.all([
  // iOS сам скругляет углы — отдаём квадрат без скругления
  png(iconSvg({ scale: 0.86 }), 180, 'apple-touch-icon-180x180.png'),
  png(rounded, 64, 'pwa-64x64.png'),
  png(rounded, 192, 'pwa-192x192.png'),
  png(rounded, 512, 'pwa-512x512.png'),
  png(iconSvg({ scale: 0.8 }), 512, 'maskable-icon-512x512.png'),
  png(rounded, 32, 'favicon-32x32.png'),
])
console.log('icons ok')
