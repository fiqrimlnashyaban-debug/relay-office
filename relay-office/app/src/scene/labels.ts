// Lapisan label DOM biasa di atas kanvas (lebih ringan dari <Html> dan tanpa root React per label).
let layer: HTMLDivElement | null = null
export function labelLayer(): HTMLDivElement {
  if (layer && document.body.contains(layer)) return layer
  layer = document.createElement('div')
  layer.className = 'label-layer'
  document.body.appendChild(layer)
  return layer
}
