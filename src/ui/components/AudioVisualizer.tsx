import { useEffect, useRef } from 'react'
import { DEFAULT_TARGET_FPS, computeAverageEnergy, sampleSpectrumBars } from '../../player/visualizer.cjs'
import type { VisualizerConfig } from '../../player/types'

interface AudioVisualizerProps {
  config: VisualizerConfig
  playing: boolean
  supported: boolean
  getFrequencyData: (target?: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> | null
  getWaveformData: (target?: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> | null
}

const BAR_COUNT = 24
const FRAME_INTERVAL_MS = 1000 / DEFAULT_TARGET_FPS

function drawStaticFallback(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: VisualizerConfig['mode'],
) {
  context.clearRect(0, 0, width, height)
  context.strokeStyle = 'rgba(215, 216, 218, 0.22)'
  context.fillStyle = 'rgba(215, 216, 218, 0.22)'
  const midY = height / 2

  if (mode === 'spectrum-bars') {
    const gap = 3
    const barWidth = Math.max(2, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT)
    for (let i = 0; i < BAR_COUNT; i += 1) {
      const barHeight = 3
      const x = i * (barWidth + gap)
      context.fillRect(x, height - barHeight - 2, barWidth, barHeight)
    }
    return
  }

  if (mode === 'minimal') {
    context.beginPath()
    context.arc(width / 2, midY, Math.min(width, height) * 0.16, 0, Math.PI * 2)
    context.lineWidth = 1.5
    context.stroke()
    return
  }

  context.beginPath()
  context.moveTo(0, midY)
  context.lineTo(width, midY)
  context.lineWidth = 1.25
  context.stroke()
}

function drawFrame(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: VisualizerConfig,
  frequencyData: Uint8Array<ArrayBuffer> | null,
  waveformData: Uint8Array<ArrayBuffer> | null,
  barBuffer: Float32Array,
) {
  if (!frequencyData && !waveformData) {
    drawStaticFallback(context, width, height, config.mode)
    return
  }

  context.clearRect(0, 0, width, height)

  if (config.mode === 'spectrum-bars') {
    const bars = sampleSpectrumBars(frequencyData, BAR_COUNT, config.intensity, barBuffer)
    const gap = 3
    const barWidth = Math.max(2, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT)
    context.fillStyle = 'rgba(215, 216, 218, 0.78)'
    for (let i = 0; i < BAR_COUNT; i += 1) {
      const barHeight = Math.max(2, bars[i] * (height - 4))
      const x = i * (barWidth + gap)
      context.fillRect(x, height - barHeight - 2, barWidth, barHeight)
    }
    return
  }

  if (config.mode === 'waveform' && waveformData && waveformData.length) {
    const midY = height / 2
    const slice = width / Math.max(1, waveformData.length - 1)
    context.beginPath()
    for (let i = 0; i < waveformData.length; i += 1) {
      const normalized = (waveformData[i] - 128) / 128
      const y = midY + normalized * (height * 0.42) * config.intensity
      const x = i * slice
      if (i === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    }
    context.strokeStyle = 'rgba(215, 216, 218, 0.82)'
    context.lineWidth = 1.5
    context.stroke()
    return
  }

  if (config.mode === 'frequency-spectrum' && frequencyData && frequencyData.length) {
    const slice = width / Math.max(1, frequencyData.length - 1)
    context.beginPath()
    context.moveTo(0, height)
    for (let i = 0; i < frequencyData.length; i += 1) {
      const magnitude = Math.min(1, (frequencyData[i] / 255) * config.intensity)
      context.lineTo(i * slice, height - magnitude * (height - 4) - 2)
    }
    context.lineTo(width, height)
    context.closePath()
    context.fillStyle = 'rgba(215, 216, 218, 0.18)'
    context.fill()
    context.strokeStyle = 'rgba(215, 216, 218, 0.78)'
    context.lineWidth = 1.25
    context.stroke()
    return
  }

  const energy = computeAverageEnergy(frequencyData, config.intensity)
  const centerX = width / 2
  const centerY = height / 2
  const baseRadius = Math.min(width, height) * 0.16
  const radius = baseRadius + energy * Math.min(width, height) * 0.28
  context.beginPath()
  context.arc(centerX, centerY, radius, 0, Math.PI * 2)
  context.fillStyle = `rgba(215, 216, 218, ${0.08 + energy * 0.2})`
  context.fill()
  context.strokeStyle = 'rgba(215, 216, 218, 0.75)'
  context.lineWidth = 1.5
  context.stroke()
}

export function AudioVisualizer({
  config,
  playing,
  supported,
  getFrequencyData,
  getWaveformData,
}: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const barBufferRef = useRef<Float32Array>(new Float32Array(BAR_COUNT))
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return

    let rafId: number | null = null
    let lastDrawAt = 0
    let disposed = false

    const mediaQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
    let reducedMotion = Boolean(mediaQuery?.matches)

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const width = Math.max(1, Math.round(rect.width))
      const height = Math.max(1, Math.round(rect.height))
      sizeRef.current = { width, height }
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const cancelLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const renderStatic = () => {
      const { width, height } = sizeRef.current
      if (width <= 0 || height <= 0) return
      drawStaticFallback(context, width, height, config.mode)
    }

    const canAnimate = () => (
      !disposed
      && config.enabled
      && supported
      && playing
      && !reducedMotion
      && (typeof document === 'undefined' || document.visibilityState !== 'hidden')
    )

    const tick = (now: number) => {
      if (!canAnimate()) {
        rafId = null
        renderStatic()
        return
      }
      if (now - lastDrawAt >= FRAME_INTERVAL_MS) {
        lastDrawAt = now
        const { width, height } = sizeRef.current
        if (width > 0 && height > 0) {
          const frequencyData = config.mode === 'waveform' ? null : getFrequencyData()
          const waveformData = config.mode === 'waveform' ? getWaveformData() : null
          drawFrame(context, width, height, config, frequencyData, waveformData, barBufferRef.current)
        }
      }
      rafId = window.requestAnimationFrame(tick)
    }

    const startOrStop = () => {
      cancelLoop()
      if (canAnimate()) {
        lastDrawAt = 0
        rafId = window.requestAnimationFrame(tick)
      } else {
        renderStatic()
      }
    }

    const handleVisibility = () => startOrStop()
    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches
      startOrStop()
    }

    resizeCanvas()
    startOrStop()

    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        resizeCanvas()
        if (!canAnimate()) renderStatic()
      })
      observer.observe(canvas)
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility)
    }
    mediaQuery?.addEventListener?.('change', handleMotionChange)

    return () => {
      disposed = true
      cancelLoop()
      observer?.disconnect()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility)
      }
      mediaQuery?.removeEventListener?.('change', handleMotionChange)
    }
  }, [config, playing, supported, getFrequencyData, getWaveformData])

  return (
    <canvas
      ref={canvasRef}
      className="visualizer-canvas"
      role="img"
      aria-label={config.enabled && supported ? `Audio visualizer (${config.mode})` : 'Audio visualizer (static)'}
    />
  )
}
