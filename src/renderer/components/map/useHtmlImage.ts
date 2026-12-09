import { useEffect, useState } from 'react'

export type ImageStatus = 'loading' | 'loaded' | 'error'

/** Loads an image element for Konva. */
export function useHtmlImage(src: string | null): [HTMLImageElement | null, ImageStatus] {
  const [state, setState] = useState<{ img: HTMLImageElement | null; status: ImageStatus }>({
    img: null,
    status: 'loading'
  })

  useEffect(() => {
    if (!src) return
    setState({ img: null, status: 'loading' })
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => setState({ img, status: 'loaded' })
    img.onerror = () => setState({ img: null, status: 'error' })
    img.src = src
    return () => {
      img.onload = null
      img.onerror = null
    }
  }, [src])

  return [state.img, state.status]
}
