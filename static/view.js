export class View {
  constructor(canvas, world, opts = {}) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d")
    this.world = world

    this.centerX = 0
    this.centerY = 0
    this.scale = opts.initialZoom || 0.3
    this.minScale = 0
    this.maxScale = Infinity

    this.running = false
    this.paused = false
    this.showSplash = true

    this.drag = { active: false, x: 0, y: 0, moved: false }
    this.selected = null
    this.overviewMode = false

    this.fps = 0
    this.frameCount = 0
    this.fpsTime = 0

    // Load logo for splash screen
    if (opts.logoUrl) {
      this.logo = new Image()
      this.logo.src = opts.logoUrl
    }

    // State persistence
    this.storageKey = "kantlaplace-state"
    this.hasSavedState = localStorage.getItem(this.storageKey) !== null
    this.continueFromSaved = this.hasSavedState

    // Rock count selection and settling
    this.selectedRockCount = 10000
    this.settlingSteps = 0  // Counter for settling period

    this.createUI()
    this.installControls()
    this.resize()

    window.addEventListener("resize", () => this.resize())
    document.addEventListener("fullscreenchange", () => {
      setTimeout(() => this.resize(), 100)
    })
  }

  createUI() {
    const parent = this.canvas.parentElement
    const wrap = document.createElement("div")
    wrap.style.position = "relative"
    wrap.style.display = "inline-block"
    parent.insertBefore(wrap, this.canvas)
    wrap.appendChild(this.canvas)
    this.wrap = wrap
    this.canvas.style.display = "block"

    // Top-right buttons
    const btnContainer = document.createElement("div")
    btnContainer.style.cssText = "position:absolute;top:8px;right:8px;z-index:10;display:flex;gap:8px"
    wrap.appendChild(btnContainer)

    // Speed slider
    const speedContainer = document.createElement("div")
    speedContainer.style.cssText = "display:flex;align-items:center;gap:4px;color:#fff;font:12px monospace"

    const speedLabel = document.createElement("span")
    speedLabel.textContent = "speed:"
    speedContainer.appendChild(speedLabel)

    const speedSlider = document.createElement("input")
    speedSlider.type = "range"
    speedSlider.min = "0"
    speedSlider.max = "100"
    speedSlider.value = "10"
    speedSlider.style.cssText = "width:100px;cursor:pointer"

    const updateSpeed = () => {
      // Exponential: 0->1, 50->100, 100->25000
      this.stepsPerFrame = Math.round(Math.pow(10, speedSlider.value / 22.7))
      const label = this.stepsPerFrame >= 1000
        ? (this.stepsPerFrame / 1000).toFixed(this.stepsPerFrame >= 10000 ? 0 : 1) + "k"
        : this.stepsPerFrame
      speedValue.textContent = label + "x"
    }
    speedSlider.addEventListener("input", updateSpeed)
    speedContainer.appendChild(speedSlider)

    const speedValue = document.createElement("span")
    speedValue.textContent = "2x"
    speedValue.style.minWidth = "40px"
    speedContainer.appendChild(speedValue)

    btnContainer.appendChild(speedContainer)

    updateSpeed()  // Initialize from slider value

    // Size slider (display magnifier)
    const sizeContainer = document.createElement("div")
    sizeContainer.style.cssText = "display:flex;align-items:center;gap:4px;color:#fff;font:12px monospace"

    const sizeLabel = document.createElement("span")
    sizeLabel.textContent = "size:"
    sizeContainer.appendChild(sizeLabel)

    const sizeSlider = document.createElement("input")
    sizeSlider.type = "range"
    sizeSlider.min = "0"
    sizeSlider.max = "100"
    sizeSlider.value = "50"
    sizeSlider.style.cssText = "width:80px;cursor:pointer"

    this.displayMagnifier = 2000  // Default

    const updateSize = () => {
      // Exponential: 0->100, 50->2000, 100->50000
      this.displayMagnifier = Math.round(100 * Math.pow(10, sizeSlider.value / 33.3))
      const label = this.displayMagnifier >= 1000
        ? (this.displayMagnifier / 1000).toFixed(this.displayMagnifier >= 10000 ? 0 : 1) + "k"
        : this.displayMagnifier
      sizeValue.textContent = label + "×"
    }
    sizeSlider.addEventListener("input", updateSize)
    sizeContainer.appendChild(sizeSlider)

    const sizeValue = document.createElement("span")
    sizeValue.textContent = "2k×"
    sizeValue.style.minWidth = "40px"
    sizeContainer.appendChild(sizeValue)

    btnContainer.appendChild(sizeContainer)

    updateSize()  // Initialize from slider value

    const fsBtn = document.createElement("button")
    fsBtn.textContent = "fullscreen"
    fsBtn.addEventListener("click", () => this.toggleFullscreen())
    btnContainer.appendChild(fsBtn)

    this.btnContainer = btnContainer

    // Info panel
    const panel = document.createElement("div")
    panel.style.cssText = `
      position:absolute;top:8px;left:8px;z-index:10;display:none;
      padding:10px;background:rgba(0,0,0,0.75);color:#fff;
      font:12px monospace;border-radius:4px;min-width:150px;
    `
    wrap.appendChild(panel)

    const header = document.createElement("div")
    header.style.cssText = "display:flex;justify-content:space-between;margin-bottom:8px"
    panel.appendChild(header)

    const title = document.createElement("span")
    title.textContent = "Rock"
    header.appendChild(title)

    const closeBtn = document.createElement("button")
    closeBtn.textContent = "x"
    closeBtn.style.cssText = "border:none;background:none;color:#fff;cursor:pointer;font-size:14px"
    closeBtn.addEventListener("click", () => this.selected = null)
    header.appendChild(closeBtn)

    const stats = document.createElement("div")
    stats.style.whiteSpace = "pre"
    panel.appendChild(stats)

    this.panel = panel
    this.panelTitle = title
    this.panelStats = stats
  }

  resize() {
    const isFullscreen = document.fullscreenElement === this.wrap

    let width, height
    if (isFullscreen) {
      width = window.innerWidth
      height = window.innerHeight
    } else {
      width = this.wrap.parentElement?.clientWidth || 800
      height = width * 0.75
    }

    const dpr = window.devicePixelRatio || 1
    this.canvas.style.width = width + "px"
    this.canvas.style.height = height + "px"
    this.canvas.width = width * dpr
    this.canvas.height = height * dpr
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  get width() {
    return this.canvas.width / (window.devicePixelRatio || 1)
  }

  get height() {
    return this.canvas.height / (window.devicePixelRatio || 1)
  }

  toScreenX(wx) {
    return this.width / 2 + (wx - this.centerX) * this.scale
  }

  toScreenY(wy) {
    return this.height / 2 + (wy - this.centerY) * this.scale
  }

  toWorldX(sx) {
    return (sx - this.width / 2) / this.scale + this.centerX
  }

  toWorldY(sy) {
    return (sy - this.height / 2) / this.scale + this.centerY
  }

  eventToCanvas(e) {
    const rect = this.canvas.getBoundingClientRect()
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    }
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      this.wrap.requestFullscreen()
    } else {
      document.exitFullscreen()
    }
  }

  rockAt(sx, sy) {
    const wx = this.toWorldX(sx)
    const wy = this.toWorldY(sy)

    let best = null
    let bestDist = Infinity

    for (const rock of this.world.rocks) {
      if (rock.removed) continue
      const dx = wx - rock.x
      const dy = wy - rock.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      const clickRadius = Math.max(rock.radius, 10 / this.scale)

      if (dist < clickRadius && dist < bestDist) {
        bestDist = dist
        best = rock
      }
    }
    return best
  }

  installControls() {
    this.canvas.addEventListener("mousedown", e => {
      const p = this.eventToCanvas(e)
      this.drag = { active: true, x: p.x, y: p.y, moved: false }
    })

    window.addEventListener("mousemove", e => {
      if (!this.drag.active) return
      const p = this.eventToCanvas(e)
      const dx = p.x - this.drag.x
      const dy = p.y - this.drag.y
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.drag.moved = true
      this.centerX -= dx / this.scale
      this.centerY -= dy / this.scale
      this.drag.x = p.x
      this.drag.y = p.y
    })

    window.addEventListener("mouseup", () => {
      this.drag.active = false
    })

    this.canvas.addEventListener("click", e => {
      if (this.showSplash) {
        const p = this.eventToCanvas(e)
        // Check if clicking on checkbox
        if (this.hasSavedState && this.checkboxBounds) {
          const b = this.checkboxBounds
          if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
            this.continueFromSaved = !this.continueFromSaved
            return
          }
        }
        // Check if clicking on rock count options
        if (this.rockCountBounds) {
          for (const b of this.rockCountBounds) {
            if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
              this.selectedRockCount = b.count
              this.continueFromSaved = false  // Clear continue checkbox when changing rock count
              return
            }
          }
        }
        // Start simulation
        this.startSimulation()
        return
      }
      if (this.drag.moved) return
      const p = this.eventToCanvas(e)
      this.selected = this.rockAt(p.x, p.y)
    })

    this.canvas.addEventListener("wheel", e => {
      const p = this.eventToCanvas(e)
      const wx = this.toWorldX(p.x)
      const wy = this.toWorldY(p.y)
      const factor = Math.exp(-e.deltaY * 0.001)
      this.scale = Math.max(this.minScale, Math.min(this.maxScale, this.scale * factor))
      this.centerX = wx - (p.x - this.width / 2) / this.scale
      this.centerY = wy - (p.y - this.height / 2) / this.scale
      e.preventDefault()
    }, { passive: false })

    window.addEventListener("keydown", e => {
      if (this.showSplash) {
        this.startSimulation()
        return
      }
      if (e.key === "Shift" && !this.overviewMode) {
        this.overviewMode = true
        // Clear all trails when entering overview mode
        for (const rock of this.world.rocks) {
          rock.trail = []
        }
        this.trailRecordCounter = 0
      }
      if (e.key === " ") {
        this.paused = !this.paused
        e.preventDefault()
      }
      if (e.key === "f") this.toggleFullscreen()
      if (e.key === "r") {
        this.centerX = 0
        this.centerY = 0
        this.scale = 0.3
      }
      if (e.key === "Escape") this.selected = null
    })

    window.addEventListener("keyup", e => {
      if (e.key === "Shift") this.overviewMode = false
    })
  }

  updatePanel() {
    if (!this.selected || this.selected.removed) {
      this.selected = null
      this.panel.style.display = "none"
      return
    }

    this.panel.style.display = "block"
    const rock = this.selected
    const dist = Math.sqrt(rock.x * rock.x + rock.y * rock.y)
    const speed = Math.sqrt(rock.vx * rock.vx + rock.vy * rock.vy)
    const totalMass = rock.mass + rock.gasMass
    const earthMass = this.world.formatEarthMass(totalMass / this.world.earthMass)
    const gasPercent = (rock.gasFraction * 100).toFixed(1)

    const lines = [
      `Mass: ${earthMass}`,
      `Gas: ${gasPercent}%`,
      `Distance: ${dist.toFixed(0)}M km`,
      `Speed: ${speed.toFixed(1)} km/s`,
    ]

    // Show minimum mass for gas capture at this distance
    const minCaptureMass = this.world.getMinGasCaptureMass(dist)
    const minCaptureEarth = this.world.formatEarthMass(minCaptureMass / this.world.earthMass)
    const captureRate = this.world.getGasCaptureRate(rock, dist)
    if (captureRate > 0) {
      lines.push(`Capture: ${(captureRate * 100).toFixed(2)}%/step`)
    } else {
      lines.push(`Need ${minCaptureEarth} to capture`)
    }

    this.panelStats.textContent = lines.join("\n")
  }

  drawSplash() {
    const ctx = this.ctx
    const w = this.width
    const h = this.height

    // Dark background with stars
    ctx.fillStyle = "#050510"
    ctx.fillRect(0, 0, w, h)

    // Random stars
    ctx.fillStyle = "#ffffff"
    for (let i = 0; i < 100; i++) {
      const x = (Math.sin(i * 127.1) * 0.5 + 0.5) * w
      const y = (Math.cos(i * 311.7) * 0.5 + 0.5) * h
      const size = 1 + Math.random()
      ctx.beginPath()
      ctx.arc(x, y, size, 0, Math.PI * 2)
      ctx.fill()
    }

    // Draw logo if loaded
    if (this.logo && this.logo.complete && this.logo.naturalWidth > 0) {
      const logoScale = Math.min(w * 0.35 / this.logo.naturalWidth, h * 0.25 / this.logo.naturalHeight)
      const logoW = this.logo.naturalWidth * logoScale
      const logoH = this.logo.naturalHeight * logoScale
      const logoX = (w - logoW) / 2
      const logoY = h * 0.08
      ctx.drawImage(this.logo, logoX, logoY, logoW, logoH)
    }

    // Title
    ctx.fillStyle = "#ffffff"
    ctx.font = "bold 48px Georgia, serif"
    ctx.textAlign = "center"
    ctx.fillText("Kant-Laplace", w / 2, h * 0.42)

    // Subtitle
    ctx.font = "18px Georgia, serif"
    ctx.fillStyle = "#aaaaaa"
    ctx.fillText("Nebular Hypothesis Simulation", w / 2, h * 0.50)

    // Description
    ctx.font = "14px Georgia, serif"
    ctx.fillStyle = "#888888"
    ctx.fillText("Watch rocks collide and form planets around a sun", w / 2, h * 0.58)

    // Controls
    ctx.font = "13px monospace"
    ctx.fillStyle = "#666666"
    const controls = [
      "Drag to pan • Scroll to zoom • Click rock to inspect",
      "Space: Pause  |  R: Reset view  |  F: Fullscreen",
    ]
    controls.forEach((line, i) => {
      ctx.fillText(line, w / 2, h * 0.72 + i * 20)
    })

    // Continue checkbox (if saved state exists)
    if (this.hasSavedState) {
      ctx.font = "14px monospace"
      const boxSize = 14
      const textWidth = ctx.measureText("Continue saved simulation").width
      const totalWidth = boxSize + 8 + textWidth
      const boxX = (w - totalWidth) / 2
      const boxY = h * 0.82

      // Draw checkbox box
      ctx.strokeStyle = "#aaaaaa"
      ctx.lineWidth = 1
      ctx.strokeRect(boxX, boxY, boxSize, boxSize)

      // Draw checkmark if checked
      if (this.continueFromSaved) {
        ctx.fillStyle = "#88ff88"
        ctx.font = "bold 12px monospace"
        ctx.textAlign = "center"
        ctx.fillText("✓", boxX + boxSize / 2, boxY + boxSize - 3)
      }

      // Draw label
      ctx.fillStyle = "#aaaaaa"
      ctx.font = "14px monospace"
      ctx.textAlign = "left"
      ctx.fillText("Continue saved simulation", boxX + boxSize + 8, boxY + boxSize - 2)

      // Store checkbox bounds for click detection
      this.checkboxBounds = { x: boxX, y: boxY, w: totalWidth, h: boxSize }

      ctx.textAlign = "center"
    }

    // Rock count dropdown
    const rockOptions = [3000, 10000, 30000, 100000]
    const dropdownY = h * (this.hasSavedState ? 0.87 : 0.82)
    ctx.font = "14px monospace"
    ctx.fillStyle = "#aaaaaa"
    ctx.textAlign = "center"
    ctx.fillText("Rocks:", w / 2 - 80, dropdownY)

    // Draw dropdown options
    const optionWidth = 45
    const startX = w / 2 - 30
    this.rockCountBounds = []
    for (let i = 0; i < rockOptions.length; i++) {
      const optX = startX + i * (optionWidth + 5)
      const isSelected = this.selectedRockCount === rockOptions[i]

      // Draw option box
      ctx.strokeStyle = isSelected ? "#88ff88" : "#666666"
      ctx.fillStyle = isSelected ? "rgba(136, 255, 136, 0.2)" : "transparent"
      ctx.lineWidth = isSelected ? 2 : 1
      ctx.fillRect(optX, dropdownY - 12, optionWidth, 18)
      ctx.strokeRect(optX, dropdownY - 12, optionWidth, 18)

      // Draw option text
      ctx.fillStyle = isSelected ? "#88ff88" : "#aaaaaa"
      ctx.textAlign = "center"
      const label = rockOptions[i] >= 1000 ? (rockOptions[i] / 1000) + "k" : rockOptions[i]
      ctx.fillText(label, optX + optionWidth / 2, dropdownY + 2)

      // Store bounds for click detection
      this.rockCountBounds.push({ x: optX, y: dropdownY - 12, w: optionWidth, h: 18, count: rockOptions[i] })
    }

    // Start prompt
    ctx.font = "16px monospace"
    ctx.fillStyle = "#ffffff"
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 300)
    ctx.globalAlpha = 0.5 + 0.5 * pulse
    ctx.fillText("Click or press any key to start", w / 2, h * 0.92)
    ctx.globalAlpha = 1
    ctx.textAlign = "left"
  }

  draw() {
    const ctx = this.ctx
    const w = this.width
    const h = this.height

    // Show splash screen
    if (this.showSplash) {
      this.drawSplash()
      this.btnContainer.style.display = "none"
      return
    } else {
      this.btnContainer.style.display = "flex"
    }

    // Dark space background
    ctx.fillStyle = "#050510"
    ctx.fillRect(0, 0, w, h)

    // Draw sun
    const sunX = this.toScreenX(0)
    const sunY = this.toScreenY(0)
    const sunR = this.overviewMode ? 20 : this.world.sunRadius * this.scale

    // Sun glow
    const gradient = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR * 3)
    gradient.addColorStop(0, "rgba(255, 200, 50, 0.8)")
    gradient.addColorStop(0.3, "rgba(255, 150, 0, 0.4)")
    gradient.addColorStop(1, "rgba(255, 100, 0, 0)")
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, w, h)

    // Sun core
    ctx.beginPath()
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2)
    ctx.fillStyle = "#ffdd44"
    ctx.fill()

    // Draw rocks (overview mode shows only top 25 with exaggerated sizes)
    if (this.overviewMode) {
      // Draw gas grid first (behind everything)
      const gridSize = this.world.gridSize
      const halfGrid = this.world.gridWidth / 2

      // Find max gas for scaling
      let maxGas = 0
      for (let i = 0; i < this.world.gasGrid.length; i++) {
        if (this.world.gasGrid[i] > maxGas) maxGas = this.world.gasGrid[i]
      }

      if (maxGas > 0) {
        for (let cy = 0; cy < this.world.gridWidth; cy++) {
          for (let cx = 0; cx < this.world.gridWidth; cx++) {
            const gas = this.world.gasGrid[cy * this.world.gridWidth + cx]
            if (gas < maxGas * 0.01) continue  // Skip nearly empty cells

            // Cell world coordinates
            const worldX = (cx - halfGrid) * gridSize
            const worldY = (cy - halfGrid) * gridSize

            // Screen coordinates
            const sx = this.toScreenX(worldX)
            const sy = this.toScreenY(worldY)
            const cellScreenSize = gridSize * this.scale

            // Skip if off screen
            if (sx + cellScreenSize < 0 || sx > w || sy + cellScreenSize < 0 || sy > h) continue

            // Color based on gas density - cyan/blue with alpha
            const intensity = Math.sqrt(gas / maxGas)  // sqrt for better visibility
            ctx.fillStyle = `hsla(200, 80%, 50%, ${intensity * 0.4})`
            ctx.fillRect(sx, sy, cellScreenSize, cellScreenSize)
          }
        }
      }

      const topRocks = this.world.getTopRocks(25)
      const maxMass = topRocks[0]?.totalMass || 1

      // Draw trails first (behind planets)
      for (const rock of topRocks) {
        if (rock.trail.length < 2) continue

        ctx.strokeStyle = `hsla(${rock.hue}, 60%, 50%, 0.4)`
        ctx.lineWidth = 1
        ctx.beginPath()
        const first = rock.trail[0]
        ctx.moveTo(this.toScreenX(first.x), this.toScreenY(first.y))

        for (let i = 1; i < rock.trail.length; i++) {
          const p = rock.trail[i]
          ctx.lineTo(this.toScreenX(p.x), this.toScreenY(p.y))
        }
        // Connect to current position
        ctx.lineTo(this.toScreenX(rock.x), this.toScreenY(rock.y))
        ctx.stroke()
      }

      // Draw planets
      // In overview mode, use fixed visual scaling based on mass ratio (not realistic radii)
      for (const rock of topRocks) {
        const sx = this.toScreenX(rock.x)
        const sy = this.toScreenY(rock.y)
        // Scale radius: largest = 6px diameter (3px radius), others proportional to cube root of total mass ratio
        const sr = 3 * Math.cbrt(rock.totalMass / maxMass)
        const gasFrac = rock.gasFraction

        // Gas giants get a glow effect
        if (gasFrac > 0.1) {
          const glowRadius = sr * (1.5 + gasFrac)
          const gradient = ctx.createRadialGradient(sx, sy, sr * 0.5, sx, sy, glowRadius)
          gradient.addColorStop(0, `hsla(200, 80%, 60%, ${0.4 * gasFrac})`)
          gradient.addColorStop(1, `hsla(200, 80%, 60%, 0)`)
          ctx.fillStyle = gradient
          ctx.beginPath()
          ctx.arc(sx, sy, glowRadius, 0, Math.PI * 2)
          ctx.fill()
        }

        // Blend color toward cyan for gas giants
        const effectiveHue = rock.hue * (1 - gasFrac * 0.5) + 200 * gasFrac * 0.5

        ctx.fillStyle = `hsl(${effectiveHue}, 70%, 60%)`
        ctx.beginPath()
        ctx.arc(sx, sy, Math.max(2, sr), 0, Math.PI * 2)
        ctx.fill()

        // White outline for visibility
        ctx.strokeStyle = "#ffffff"
        ctx.lineWidth = 1
        ctx.stroke()
      }
    } else {
      // Display magnifier: realistic radii are tiny (~0.001 units for initial rocks)
      // Controlled by size slider
      for (const rock of this.world.rocks) {
        if (rock.removed) continue

        const sx = this.toScreenX(rock.x)
        const sy = this.toScreenY(rock.y)
        const rawRadius = rock.radius * this.scale * this.displayMagnifier

        // Skip if off screen
        if (sx + rawRadius < 0 || sx - rawRadius > w || sy + rawRadius < 0 || sy - rawRadius > h) continue

        // For sub-pixel rocks, use alpha to show relative size
        // rawRadius < 1: dim the pixel; rawRadius >= 1: full opacity
        const alpha = Math.min(1, rawRadius)
        const sr = Math.max(1, rawRadius)

        // Gas giants get a glow effect and shifted color toward cyan/blue
        const gasFrac = rock.gasFraction
        if (gasFrac > 0.1 && sr > 2) {
          // Draw glow for gas giants
          const glowRadius = sr * (1 + gasFrac)
          const gradient = ctx.createRadialGradient(sx, sy, sr * 0.5, sx, sy, glowRadius)
          gradient.addColorStop(0, `hsla(200, 80%, 60%, ${0.3 * gasFrac})`)
          gradient.addColorStop(1, `hsla(200, 80%, 60%, 0)`)
          ctx.fillStyle = gradient
          ctx.beginPath()
          ctx.arc(sx, sy, glowRadius, 0, Math.PI * 2)
          ctx.fill()
        }

        // Rock color - blend toward cyan (180) for gas giants
        const effectiveHue = rock.hue * (1 - gasFrac * 0.5) + 200 * gasFrac * 0.5
        const saturation = 60 + gasFrac * 20  // More saturated for gas giants

        ctx.fillStyle = `hsla(${effectiveHue}, ${saturation}%, 50%, ${alpha})`
        ctx.beginPath()
        ctx.arc(sx, sy, sr, 0, Math.PI * 2)
        ctx.fill()

        // Selection highlight
        if (rock === this.selected) {
          ctx.strokeStyle = "#ffffff"
          ctx.lineWidth = 2
          ctx.stroke()
        }
      }
    }

    // HUD
    const stats = this.world.stats
    ctx.fillStyle = "rgba(255,255,255,0.8)"
    ctx.font = "14px monospace"

    // Gas stats
    const freeGasEarth = this.world.formatEarthMass(stats.remainingGas / this.world.earthMass)
    const capturedGasEarth = this.world.formatEarthMass(stats.totalGasMass / this.world.earthMass)

    // Total mass in Earth masses
    const totalMassEarth = this.world.formatEarthMass(stats.totalMass / this.world.earthMass)
    const runtime = this.world.formatRuntime()

    const hud = `rocks: ${stats.rocks}  mass: ${totalMassEarth}  largest: ${stats.largestMass} @ ${stats.largestDist}M km  free gas: ${freeGasEarth}  captured: ${capturedGasEarth}  years: ${stats.years}  ${runtime}  fps: ${this.fps}`
    ctx.fillText(hud, 8, h - 10)

    if (this.paused) {
      ctx.fillStyle = "#ff6666"
      ctx.fillText("PAUSED", 8, h - 26)
    }
  }

  startSimulation() {
    this.showSplash = false

    // Load saved state if checkbox is checked
    if (this.continueFromSaved && this.hasSavedState) {
      try {
        const state = JSON.parse(localStorage.getItem(this.storageKey))
        this.world.restore(state)
        this.settlingSteps = 200  // Skip settling for restored simulations
      } catch (e) {
        console.error("Failed to restore state:", e)
      }
    } else {
      // Reinitialize world with selected rock count
      this.world.rocks = []
      this.world.maxMass = 0
      this.world.simTime = 0
      this.world.collisions = 0
      this.world.merges = 0
      this.world.gridBuilt = false
      for (let i = 0; i < this.world.grid.length; i++) {
        this.world.grid[i].length = 0
      }
      this.world.initializeRocks(this.selectedRockCount)
      this.world.initializeGas()  // Reinitialize gas cloud
      this.settlingSteps = 0  // Start settling period
    }

    // Start auto-save every 5 seconds
    this.saveInterval = setInterval(() => {
      this.saveState()
    }, 5000)
  }

  saveState() {
    try {
      const state = this.world.serialize()
      localStorage.setItem(this.storageKey, JSON.stringify(state))
    } catch (e) {
      console.error("Failed to save state:", e)
    }
  }

  frame = (t) => {
    if (!this.running) return

    this.frameCount++
    if (t - this.fpsTime > 1000) {
      this.fps = this.frameCount
      this.frameCount = 0
      this.fpsTime = t
    }

    if (!this.paused && !this.showSplash) {
      // Use slower timestep during settling period (first 500 steps)
      // Base timestep 1/240 so rocks move ~750k km/step at Earth orbit (within 500k km collision dist)
      const dt = this.settlingSteps < 500 ? 1 / 2400 : 1 / 240  // 1/10 speed during settling

      // Multiple physics steps per frame (controlled by speed slider)
      for (let i = 0; i < this.stepsPerFrame; i++) {
        this.world.step(dt)
        if (this.settlingSteps < 500) this.settlingSteps++
      }

      // Record trails for top 25 rocks when in overview mode
      if (this.overviewMode) {
        this.trailRecordCounter = (this.trailRecordCounter || 0) + 1
        if (this.trailRecordCounter % 10 === 0) {  // Record every 10 frames
          const topRocks = this.world.getTopRocks(25)
          for (const rock of topRocks) {
            rock.recordPosition()
          }
        }
      }
    }

    this.updatePanel()
    this.draw()
    requestAnimationFrame(this.frame)
  }

  start() {
    if (this.running) return
    this.running = true
    requestAnimationFrame(this.frame)
  }
}
