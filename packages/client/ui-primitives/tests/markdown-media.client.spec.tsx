// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MarkdownText } from './markdown-test-components.tsx'
import type { MarkdownPathImages } from '../src/markdown/MarkdownText.tsx'

afterEach(cleanup)

const vocabulary: MarkdownPathImages = { resolve: value => `https://files.example.com${value}` }

const renderMedia = (text: string) => render(<MarkdownText text={text} pathImages={vocabulary} />)

describe('MarkdownText playable media', () => {
  it.each(['mp4', 'webm', 'MOV'])('renders a video player for .%s', (extension) => {
    const { container } = renderMedia(`![clip](/tmp/fox.${extension})`)
    const video = container.querySelector('video')
    expect(video?.getAttribute('src')).toBe(`https://files.example.com/tmp/fox.${extension}`)
    expect(video?.hasAttribute('controls')).toBe(true)
    expect(video?.getAttribute('aria-label')).toBe('clip')
    expect(container.querySelector('img')).toBeNull()
  })

  it.each(['mp3', 'wav', 'flac'])('renders an audio player for .%s', (extension) => {
    const { container } = renderMedia(`![take](/tmp/take.${extension})`)
    expect(container.querySelector('audio')?.getAttribute('src'))
      .toBe(`https://files.example.com/tmp/take.${extension}`)
    expect(container.querySelector('video')).toBeNull()
  })

  it('captions the file name and offers the raw bytes', () => {
    const { container } = renderMedia('![clip](/tmp/fox.mp4)')
    expect(screen.getByText('fox.mp4')).toBeTruthy()
    const open = container.querySelector('a')
    expect(open?.getAttribute('href')).toBe('https://files.example.com/tmp/fox.mp4')
    expect(open?.getAttribute('target')).toBe('_blank')
  })

  it('keeps a still picture for image extensions', () => {
    const { container } = renderMedia('![still](/tmp/fox.png)')
    expect(container.querySelector('img')).toBeTruthy()
    expect(container.querySelector('video')).toBeNull()
  })

  it('degrades to alt text when the player source fails', () => {
    const { container } = renderMedia('![clip](/tmp/fox.mp4)')
    fireEvent.error(container.querySelector('video')!)
    expect(container.querySelector('video')).toBeNull()
    expect(container.textContent).toBe('clip')
  })

  it('stays inert while streaming', () => {
    const { container } = render(
      <MarkdownText text="![clip](/tmp/fox.mp4)" pathImages={vocabulary} streaming />,
    )
    expect(container.querySelector('video')).toBeNull()
    expect(container.textContent).toBe('clip')
  })
})
