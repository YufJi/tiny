export type AnimationAnimate = {
  type: string
  args: unknown[]
}

export type AnimationAction = {
  animates: AnimationAnimate[]
  option: {
    transformOrigin?: string
    transition: {
      duration: number
      timingFunction: string
      delay: number
    }
  }
}

export type AnimationExport = { actions: AnimationAction[] }

export type AnimationStyle = {
  style: Record<string, unknown>
  transformOrigin?: string
  transform: string
  transitionProperty: string
  transition: string
}

const angle = (value: unknown): string => (
  typeof value === 'number' ? `${value}deg` : String(value)
)

const length = (value: unknown): string => (
  typeof value === 'number' ? `${value}px` : String(value)
)

/**
 * Convert one exported `wx.createAnimation()` action into CSS style fields.
 *
 * Shared contract between the service API layer (`@tiny-devkit/api`) and
 * WebView renderers (`@tiny-devkit/renderer-webview`).
 */
export function animationToStyle(action: AnimationAction): AnimationStyle {
  const animates = action?.animates
  const option = action?.option ?? {}
  const transition = option.transition
  if (transition === undefined || animates === undefined) {
    return { style: {}, transformOrigin: '', transform: '', transitionProperty: '', transition: '' }
  }
  const transform = animates
    .filter(({ type }) => type !== 'style')
    .map(({ type, args }) => {
      switch (type) {
        case 'matrix':
          return `matrix(${args.join(',')})`
        case 'matrix3d':
          return `matrix3d(${args.join(',')})`
        case 'rotate':
          return `rotate(${angle(args[0])})`
        case 'rotate3d':
          return `rotate3d(${args[0]},${args[1]},${args[2]},${angle(args[3])})`
        case 'rotateX':
          return `rotateX(${angle(args[0])})`
        case 'rotateY':
          return `rotateY(${angle(args[0])})`
        case 'rotateZ':
          return `rotateZ(${angle(args[0])})`
        case 'scale':
          return `scale(${args[0]},${args[1] ?? args[0]})`
        case 'scale3d':
          return `scale3d(${args[0]},${args[1]},${args[2]})`
        case 'scaleX':
          return `scaleX(${args[0]})`
        case 'scaleY':
          return `scaleY(${args[0]})`
        case 'scaleZ':
          return `scaleZ(${args[0]})`
        case 'translate':
          return `translate(${length(args[0])},${length(args[1] ?? 0)})`
        case 'translate3d':
          return `translate3d(${length(args[0])},${length(args[1])},${length(args[2])})`
        case 'translateX':
          return `translateX(${length(args[0])})`
        case 'translateY':
          return `translateY(${length(args[0])})`
        case 'translateZ':
          return `translateZ(${length(args[0])})`
        case 'skew':
          return `skew(${angle(args[0])},${angle(args[1] ?? 0)})`
        case 'skewX':
          return `skewX(${angle(args[0])})`
        case 'skewY':
          return `skewY(${angle(args[0])})`
        default:
          return ''
      }
    })
    .join(' ')
  const style = animates
    .filter(({ type }) => type === 'style')
    .reduce<Record<string, unknown>>((result, item) => {
      result[String(item.args[0])] = item.args[1]
      return result
    }, {})
  return {
    style,
    transformOrigin: option.transformOrigin,
    transform,
    transitionProperty: ['transform', ...Object.keys(style)].join(','),
    transition: `${transition.duration}ms ${transition.timingFunction} ${transition.delay}ms`,
  }
}
