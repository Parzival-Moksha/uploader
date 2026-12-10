'use client'

// Shown in place of the 3D world when the browser has no WebGL (WebglBoundary.tsx).
const VIDEO = 'https://youtu.be/X5pplG1zsFE'

export default function NoWebgl() {
  return (
    <div role="alert" className="flex min-h-full items-center justify-center p-6 text-white" style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}>
      <div className="max-w-lg space-y-4 text-base leading-relaxed">
        <h1 className="text-2xl font-semibold">The Oasis is a 3D world, and this browser isn&apos;t giving it any 3D graphics.</h1>
        <p>Usually it&apos;s one switch: open your browser&apos;s settings, search for &quot;acceleration&quot;, turn on graphics (or hardware) acceleration, and restart the browser.</p>
        <p>If that doesn&apos;t help, try Chrome or Edge, or another computer.</p>
        <p className="flex flex-wrap gap-3 pt-2">
          <button type="button" onClick={() => window.location.reload()} className="rounded bg-white px-4 py-2 font-semibold text-black">Try again</button>
          <a href={VIDEO} target="_blank" rel="noreferrer" className="rounded border border-white/60 px-4 py-2">Watch it instead (5 minutes)</a>
        </p>
      </div>
    </div>
  )
}
