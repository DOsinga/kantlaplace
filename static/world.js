// Kant-Laplace nebular hypothesis simulation
// Rocks orbiting a sun, colliding and forming planets

export class Rock {
  static nextId = 0

  // Realistic radius constant: calibrated so Earth (125 mass) = 0.00637 units (6,371 km)
  // Gas is ~4.2× less dense than rock
  static RADIUS_SCALE = 0.00127
  static GAS_DENSITY_RATIO = 4.2

  constructor(x, y, vx, vy, mass) {
    this.id = Rock.nextId++
    this.x = x
    this.y = y
    this.vx = vx
    this.vy = vy
    this.mass = mass      // Solid (rock/ice) mass
    this.gasMass = 0      // Gas mass (H₂/He captured)
    // Realistic radius: accounts for gas being less dense
    const effectiveMass = mass + Rock.GAS_DENSITY_RATIO * this.gasMass
    this.radius = Rock.RADIUS_SCALE * Math.cbrt(effectiveMass)
    this.removed = false
    this.cellIndex = -1  // Current grid cell index
    this.trail = []  // Position history for orbit visualization
    this.trailMax = 5000  // Max trail length

    // Color based on initial distance from sun (hotter = more yellow, cooler = more blue)
    this.hue = 0
  }

  // Total mass including gas (for gravity calculations)
  get totalMass() {
    return this.mass + this.gasMass
  }

  // Gas fraction (0 to 1)
  get gasFraction() {
    const total = this.mass + this.gasMass
    return total > 0 ? this.gasMass / total : 0
  }

  recordPosition() {
    this.trail.push({ x: this.x, y: this.y })
    if (this.trail.length > this.trailMax) {
      this.trail.shift()
    }
  }

  update() {
    // Realistic radius: accounts for gas being less dense
    const effectiveMass = this.mass + Rock.GAS_DENSITY_RATIO * this.gasMass
    this.radius = Rock.RADIUS_SCALE * Math.cbrt(effectiveMass)
  }
}

export class World {
  constructor(config = {}) {
    // Sun properties
    this.sunMass = config.sunMass || 100000
    this.sunRadius = config.sunRadius || 50

    // Gravitational constant (tuned for visual effect)
    this.G = config.G || 50
    // Separate (weaker) G for rock-rock interactions to reduce scattering
    this.microG = config.microG || 5  // 10x weaker than sun gravity

    // World bounds (for spatial hashing)
    this.worldRadius = config.worldRadius || 3000

    // Fixed grid for spatial hashing: 150x150 cells covering -3000 to 3000
    this.gridSize = 40  // 6000 / 150 = 40 units per cell
    this.gridWidth = 150
    this.gridOffset = this.worldRadius  // Convert -3000..3000 to 0..6000

    // Pre-allocate grid cells
    this.grid = new Array(this.gridWidth * this.gridWidth)
    for (let i = 0; i < this.grid.length; i++) {
      this.grid[i] = []
    }

    // Gas grid - stores gas mass per cell
    // Gas is distributed with more in outer regions (where it's cooler)
    this.gasGrid = new Float32Array(this.gridWidth * this.gridWidth)
    this.initializeGas()

    // Rocks
    this.rocks = []
    this.maxMass = 0  // Track largest rock for gravity influence radius

    // Stats
    this.collisions = 0
    this.merges = 0
    this.simTime = 0
    this.startWallTime = Date.now()  // Wall clock start time

    // Earth year = orbital period at 150 units: T = 2π * sqrt(r³ / (G * M))
    const earthDist = 150
    this.earthYear = 2 * Math.PI * Math.sqrt(Math.pow(earthDist, 3) / (this.G * this.sunMass))

    // Unit conversions for display:
    // - Distance: 1 unit = 1 million km (Earth at 150 units ≈ 150M km)
    // - Mass: 125 units = 1 Earth mass (10k rocks total ~3750 units = ~30 Earth masses)
    // 15x more mass than before for stronger microgravity effects
    this.earthMass = 125
    this.distanceUnit = 1  // millions of km per unit

    // Initialize rocks
    const numRocks = config.numRocks || 10000
    this.initializeRocks(numRocks, config)
  }

  initializeRocks(numRocks, config = {}) {
    const minDist = config.minDist || 80    // Minimum distance from sun
    const maxDist = config.maxDist || 2500  // Maximum distance from sun
    const minSeparation = 5  // Minimum distance between rocks at start

    // Distribution parameters for protoplanetary disk
    // Surface density Σ ∝ r^(-1.2), so rock count n(r) ∝ r × Σ ∝ r^(-0.2)
    // Flatter than r^(-1.5) to spread material over wider range
    const r_scale = 2000  // Outer exponential cutoff

    // Scale mass per rock to keep total mass constant (~6750 units = ~54 Earth masses)
    // 10k rocks is baseline with mass 0.27-1.08 per rock (80% more than original for better accretion)
    const massScale = 10000 / numRocks
    const baseMassMin = 0.27 * massScale
    const baseMassMax = 1.08 * massScale

    // Build grid as we place rocks to check for conflicts
    let placed = 0
    let attempts = 0
    const maxAttempts = numRocks * 10

    // Precompute max probability for rejection sampling
    // Find approximate peak of distribution (around r_inner to r_scale)
    const sampleDist = (r) => Math.pow(r, -0.2) * Math.exp(-r / r_scale)
    let maxProb = 0
    for (let r = minDist; r <= maxDist; r += 10) {
      maxProb = Math.max(maxProb, sampleDist(r))
    }

    while (placed < numRocks && attempts < maxAttempts) {
      attempts++

      // Rejection sampling for smooth distribution
      let r
      while (true) {
        r = minDist + Math.random() * (maxDist - minDist)
        const prob = sampleDist(r) / maxProb
        if (Math.random() < prob) break
      }

      // Random angle
      const angle = Math.random() * Math.PI * 2

      // Position
      const x = r * Math.cos(angle)
      const y = r * Math.sin(angle)

      // Check if too close to existing rocks using grid
      const [cx, cy] = this.getCellCoords(x, y)
      let tooClose = false

      // Check 3x3 neighborhood
      outer: for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || nx >= this.gridWidth || ny < 0 || ny >= this.gridWidth) continue

          const cell = this.grid[ny * this.gridWidth + nx]
          for (const other of cell) {
            const ddx = x - other.x
            const ddy = y - other.y
            if (ddx * ddx + ddy * ddy < minSeparation * minSeparation) {
              tooClose = true
              break outer
            }
          }
        }
      }

      if (tooClose) continue

      // Orbital velocity for circular orbit: v = sqrt(G * M / r)
      const orbitalSpeed = Math.sqrt(this.G * this.sunMass / r)

      // Add some variation (0.95 to 1.05 of orbital speed) - less variation = more stable initially
      const speedVariation = 0.95 + Math.random() * 0.1

      // Velocity perpendicular to radius (counter-clockwise)
      // Add small radial component for variety
      const radialVariation = (Math.random() - 0.5) * orbitalSpeed * 0.02
      const tangentialSpeed = orbitalSpeed * speedVariation

      // Perpendicular direction (counter-clockwise)
      const vx = -Math.sin(angle) * tangentialSpeed + Math.cos(angle) * radialVariation
      const vy = Math.cos(angle) * tangentialSpeed + Math.sin(angle) * radialVariation

      // Random mass - scaled to keep total mass constant across rock counts
      const mass = baseMassMin + Math.random() * (baseMassMax - baseMassMin)

      const rock = new Rock(x, y, vx, vy, mass)
      if (mass > this.maxMass) this.maxMass = mass

      // Color based on distance (red/orange near sun, blue far)
      rock.hue = 30 + (r / maxDist) * 180  // 30 (orange) to 210 (blue)

      // Add to grid immediately for future conflict checks
      const idx = this.getCellIndex(x, y)
      rock.cellIndex = idx
      this.grid[idx].push(rock)

      this.rocks.push(rock)
      placed++
    }

    console.log(`Placed ${placed} rocks in ${attempts} attempts`)

    // DEBUG: Add a 100 Earth mass rock at 500M km to test gravity dynamics
    const ADD_DEBUG_JUPITER = false  // Toggle this to enable/disable
    if (ADD_DEBUG_JUPITER) {
      const debugMass = 100 * this.earthMass  // 12,500 simulation units
      const debugDist = 500
      const debugAngle = Math.random() * Math.PI * 2
      const debugX = debugDist * Math.cos(debugAngle)
      const debugY = debugDist * Math.sin(debugAngle)
      const debugOrbitalSpeed = Math.sqrt(this.G * this.sunMass / debugDist)
      const debugVx = -Math.sin(debugAngle) * debugOrbitalSpeed
      const debugVy = Math.cos(debugAngle) * debugOrbitalSpeed
      const debugRock = new Rock(debugX, debugY, debugVx, debugVy, debugMass)
      debugRock.hue = 30  // Orange/yellow like Jupiter
      if (debugMass > this.maxMass) this.maxMass = debugMass
      const debugIdx = this.getCellIndex(debugX, debugY)
      debugRock.cellIndex = debugIdx
      this.grid[debugIdx].push(debugRock)
      this.rocks.push(debugRock)
      console.log(`DEBUG: Added 100 M⊕ rock at ${debugDist}M km`)
    }

    // Grid is already built during initialization
    this.gridBuilt = true
  }

  initializeGas() {
    // Total gas mass = ~250 Earth masses (enough for Jupiter + Saturn + extras)
    // Distributed more heavily in outer regions where it's cooler
    const totalGasMass = 250 * this.earthMass  // 31,250 simulation units

    // Gas distribution: more gas further out, but decreasing at very far distances
    // P(r) ∝ r × exp(-r/1500) - peaks around 1500M km (Saturn-ish region)
    const cellSize = this.gridSize
    const halfGrid = this.gridWidth / 2

    // First pass: calculate total weight for normalization
    let totalWeight = 0
    for (let cy = 0; cy < this.gridWidth; cy++) {
      for (let cx = 0; cx < this.gridWidth; cx++) {
        // Cell center in world coordinates
        const worldX = (cx - halfGrid + 0.5) * cellSize
        const worldY = (cy - halfGrid + 0.5) * cellSize
        const r = Math.sqrt(worldX * worldX + worldY * worldY)

        // Skip cells too close to sun (inside 100M km - gas blown away)
        if (r < 100) continue

        // Gas distribution: peaks around 1500M km
        const weight = r * Math.exp(-r / 1500)
        totalWeight += weight
      }
    }

    // Second pass: distribute gas
    for (let cy = 0; cy < this.gridWidth; cy++) {
      for (let cx = 0; cx < this.gridWidth; cx++) {
        const worldX = (cx - halfGrid + 0.5) * cellSize
        const worldY = (cy - halfGrid + 0.5) * cellSize
        const r = Math.sqrt(worldX * worldX + worldY * worldY)

        if (r < 100) {
          this.gasGrid[cy * this.gridWidth + cx] = 0
          continue
        }

        const weight = r * Math.exp(-r / 1500)
        this.gasGrid[cy * this.gridWidth + cx] = totalGasMass * weight / totalWeight
      }
    }

    // Track initial gas for stats
    this.initialGasMass = totalGasMass
    console.log(`Initialized gas cloud with ${(totalGasMass / this.earthMass).toFixed(1)} Earth masses`)
  }

  // Calculate minimum mass to capture gas at distance r (in simulation units)
  // Based on: M_min = 2.16e-4 × T^1.5 Earth masses, where T = 1000 × √(150/r)
  getMinGasCaptureMass(r) {
    // Exosphere temperature: T = 1000K × √(150/r)
    const T = 1000 * Math.sqrt(150 / Math.max(r, 1))
    // Minimum mass in Earth masses
    const minEarthMass = 2.16e-4 * Math.pow(T, 1.5)
    // Convert to simulation units
    return minEarthMass * this.earthMass
  }

  // Gas capture rate - how much gas a rock can capture per time step
  // Larger mass = faster capture, cooler region = faster capture
  getGasCaptureRate(rock, r) {
    const minMass = this.getMinGasCaptureMass(r)
    const totalMass = rock.mass + rock.gasMass

    // No capture if below threshold
    if (totalMass < minMass) return 0

    // Capture rate proportional to:
    // - How much above threshold (totalMass / minMass - 1)
    // - Mass (gravitational sphere of influence, not physical size)
    // Scaled so a 10 Earth mass body captures ~0.17% of cell gas per step
    // (reduced by 2/3 to slow gas giant growth and give other planets a chance)
    const excessRatio = totalMass / minMass - 1
    const massInEarthMasses = totalMass / this.earthMass
    const captureRate = 0.0000425 * excessRatio * massInEarthMasses
    return Math.min(captureRate, 0.1)  // Cap at 10% per step
  }

  // Diffuse gas from high-density cells to low-density neighbors
  diffuseGas() {
    const w = this.gridWidth
    const halfGrid = w / 2
    const cellSize = this.gridSize
    const diffusionRate = 0.0005  // 0.05% of difference per diffusion step (slow to preserve trails)

    // Zero out boundary cells - gas at 3B km escapes the solar system
    // This prevents boundaries from being infinite gas sources
    for (let i = 0; i < w; i++) {
      this.gasGrid[i] = 0                    // Top row (cy=0)
      this.gasGrid[(w - 1) * w + i] = 0      // Bottom row (cy=w-1)
      this.gasGrid[i * w] = 0                // Left column (cx=0)
      this.gasGrid[i * w + (w - 1)] = 0      // Right column (cx=w-1)
    }

    // Create a copy to read from while writing to original
    const oldGas = new Float32Array(this.gasGrid)

    for (let cy = 1; cy < w - 1; cy++) {
      for (let cx = 1; cx < w - 1; cx++) {
        const idx = cy * w + cx

        // Check if this cell is inside the "no gas" zone (r < 100)
        const worldX = (cx - halfGrid + 0.5) * cellSize
        const worldY = (cy - halfGrid + 0.5) * cellSize
        const r = Math.sqrt(worldX * worldX + worldY * worldY)

        if (r < 100) {
          // Solar wind blows away any gas that diffuses in
          this.gasGrid[idx] = 0
          continue
        }

        // Calculate average of 8 neighbors
        let neighborSum = 0
        let neighborCount = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue
            const nidx = (cy + dy) * w + (cx + dx)
            neighborSum += oldGas[nidx]
            neighborCount++
          }
        }
        const neighborAvg = neighborSum / neighborCount

        // Diffuse: move toward average
        const current = oldGas[idx]
        const diff = current - neighborAvg
        this.gasGrid[idx] = current - diff * diffusionRate
      }
    }
  }

  // Spatial hashing for collision detection
  getCellCoords(x, y) {
    const cx = Math.floor((x + this.gridOffset) / this.gridSize)
    const cy = Math.floor((y + this.gridOffset) / this.gridSize)
    // Clamp to grid bounds
    return [
      Math.max(0, Math.min(this.gridWidth - 1, cx)),
      Math.max(0, Math.min(this.gridWidth - 1, cy))
    ]
  }

  getCellIndex(x, y) {
    const [cx, cy] = this.getCellCoords(x, y)
    return cy * this.gridWidth + cx
  }

  buildGrid() {
    // Clear all cells without reallocating
    for (let i = 0; i < this.grid.length; i++) {
      this.grid[i].length = 0
    }

    for (const rock of this.rocks) {
      if (rock.removed) continue
      const idx = this.getCellIndex(rock.x, rock.y)
      rock.cellIndex = idx
      this.grid[idx].push(rock)
    }
  }

  updateRockCell(rock) {
    // Check if rock is outside grid bounds
    const isOutside = Math.abs(rock.x) > this.worldRadius || Math.abs(rock.y) > this.worldRadius

    if (isOutside) {
      // Remove from grid if it was inside
      if (rock.cellIndex >= 0) {
        this.removeFromGrid(rock)
        rock.cellIndex = -1
      }
      return
    }

    const newIdx = this.getCellIndex(rock.x, rock.y)
    if (newIdx !== rock.cellIndex) {
      // Remove from old cell (if it was in grid)
      if (rock.cellIndex >= 0) {
        const oldCell = this.grid[rock.cellIndex]
        const i = oldCell.indexOf(rock)
        if (i !== -1) {
          oldCell[i] = oldCell[oldCell.length - 1]
          oldCell.pop()
        }
      }
      // Add to new cell
      rock.cellIndex = newIdx
      this.grid[newIdx].push(rock)
    }
  }


  removeFromGrid(rock) {
    const cell = this.grid[rock.cellIndex]
    const i = cell.indexOf(rock)
    if (i !== -1) {
      cell[i] = cell[cell.length - 1]
      cell.pop()
    }
  }

  step(dt = 1 / 60) {
    // Build grid on first step, then incremental updates
    if (!this.gridBuilt) {
      this.buildGrid()
      this.gridBuilt = true
    }

    // Maximum distance from sun - beyond this, rocks are removed (8B km)
    const MAX_DIST = 8000

    // Apply gravity from sun and update velocities
    for (const rock of this.rocks) {
      if (rock.removed) continue

      // Distance to sun (at origin)
      const dx = -rock.x
      const dy = -rock.y
      const distSq = dx * dx + dy * dy
      const dist = Math.sqrt(distSq)

      // Check if fallen into sun
      if (dist < this.sunRadius) {
        rock.removed = true
        if (rock.cellIndex >= 0) this.removeFromGrid(rock)
        continue
      }

      // Check if escaped the solar system (beyond 8B km)
      if (dist > MAX_DIST) {
        rock.removed = true
        if (rock.cellIndex >= 0) this.removeFromGrid(rock)
        continue
      }

      // Gravitational acceleration toward sun: a = G * M / r^2
      const accel = this.G * this.sunMass / distSq

      // Unit vector toward sun
      const nx = dx / dist
      const ny = dy / dist

      // Update velocity
      rock.vx += nx * accel * dt
      rock.vy += ny * accel * dt
    }

    // Apply gravity between nearby rocks AND check collisions in same loop
    // Each rock checks based on ITS OWN influence radius, and only processes smaller rocks
    // This ensures each pair is processed exactly once by the larger rock
    const softening = 4  // ~typical collision radius

    // DEBUG timing
    const t0 = performance.now()
    let cellsChecked = 0
    let pairsChecked = 0
    let gravityApplied = 0

    for (const rock of this.rocks) {
      if (rock.removed) continue

      // Skip rocks outside the grid (escaped rocks on elliptical orbits)
      if (Math.abs(rock.x) > this.worldRadius || Math.abs(rock.y) > this.worldRadius) continue

      // Influence radius based on THIS rock's mass
      const rockInfluence = 22 * Math.sqrt(rock.totalMass)
      const rockInfluenceSq = rockInfluence * rockInfluence
      const cellsToCheck = Math.ceil(rockInfluence / this.gridSize)

      const [cx, cy] = this.getCellCoords(rock.x, rock.y)

      // Check all cells within this rock's influence radius
      const minCx = Math.max(0, cx - cellsToCheck)
      const maxCx = Math.min(this.gridWidth - 1, cx + cellsToCheck)
      const minCy = Math.max(0, cy - cellsToCheck)
      const maxCy = Math.min(this.gridWidth - 1, cy + cellsToCheck)

      for (let ny = minCy; ny <= maxCy; ny++) {
        for (let nx = minCx; nx <= maxCx; nx++) {
          cellsChecked++

          const cell = this.grid[ny * this.gridWidth + nx]
          for (const other of cell) {
            if (other === rock || other.removed) continue

            // Only process pairs where we are the larger rock (or same mass, lower ID)
            // This ensures each pair is processed exactly once
            const dominated = other.totalMass < rock.totalMass ||
                            (other.totalMass === rock.totalMass && other.id < rock.id)
            if (!dominated) continue

            pairsChecked++

            const ddx = other.x - rock.x
            const ddy = other.y - rock.y
            const distSq = ddx * ddx + ddy * ddy

            // Skip if beyond influence
            if (distSq > rockInfluenceSq) continue

            const dist = Math.sqrt(distSq)

            // Check for collision - minimum distance of 0.65 units (650,000 km)
            // Needs to be larger than distance traveled per step (~750k km at Earth orbit)
            const MIN_COLLISION_DIST = 0.65
            const collisionDist = Math.max(MIN_COLLISION_DIST, (rock.radius + other.radius) * 1.5)
            if (dist < collisionDist) {
              this.collisions++
              this.mergeRocks(rock, other)
              continue  // Skip gravity for colliding rocks
            }

            // Softened gravity: a = G * m / (r² + ε²) prevents slingshot at close range
            // Apply gravity BOTH ways since we process each pair once
            // Use weaker microG to reduce scattering while preserving accretion
            const grav = this.microG / (distSq + softening * softening)
            const nx_unit = ddx / dist
            const ny_unit = ddy / dist

            // Apply to rock (toward other)
            const accelRock = grav * other.totalMass
            rock.vx += nx_unit * accelRock * dt
            rock.vy += ny_unit * accelRock * dt

            // Apply to other (toward rock) - Newton's 3rd law
            const accelOther = grav * rock.totalMass
            other.vx -= nx_unit * accelOther * dt
            other.vy -= ny_unit * accelOther * dt

            gravityApplied++
          }
        }
      }
    }

    // DEBUG: log timing every ~100 steps
    if (Math.random() < 0.01) {
      const elapsed = performance.now() - t0
      console.log(`Gravity: ${elapsed.toFixed(1)}ms, cells: ${cellsChecked}, pairs: ${pairsChecked}, gravity: ${gravityApplied}`)
    }

    // Update positions and grid cells
    for (const rock of this.rocks) {
      if (rock.removed) continue

      rock.x += rock.vx * dt
      rock.y += rock.vy * dt
      this.updateRockCell(rock)
    }

    // Gas capture
    const ENABLE_GAS_CAPTURE = true
    if (ENABLE_GAS_CAPTURE) {
      for (const rock of this.rocks) {
        if (rock.removed) continue
        if (rock.cellIndex < 0) continue  // Outside grid

        const r = Math.sqrt(rock.x * rock.x + rock.y * rock.y)
        const captureRate = this.getGasCaptureRate(rock, r)

        if (captureRate > 0) {
          const gasAvailable = this.gasGrid[rock.cellIndex]
          if (gasAvailable > 0) {
            const captured = gasAvailable * captureRate
            rock.gasMass += captured
            this.gasGrid[rock.cellIndex] -= captured
            rock.update()  // Update radius
            // Update maxMass if this rock is now the largest
            if (rock.totalMass > this.maxMass) this.maxMass = rock.totalMass
          }
        }
      }

      // Gas diffusion - smooth out density differences (every ~10 steps for performance)
      if (Math.random() < 0.1) {
        this.diffuseGas()
      }
    }

    // Track simulation time
    this.simTime += dt

    // Remove dead rocks periodically
    if (Math.random() < 0.01) {
      this.rocks = this.rocks.filter(r => !r.removed)
    }
  }

  mergeRocks(a, b) {
    this.merges++

    // Total mass includes both solid and gas
    const totalSolidMass = a.mass + b.mass
    const totalGasMass = a.gasMass + b.gasMass
    const totalMass = totalSolidMass + totalGasMass

    if (totalMass > this.maxMass) this.maxMass = totalMass

    // Conservation of momentum using total mass (solid + gas)
    const aTotalMass = a.mass + a.gasMass
    const bTotalMass = b.mass + b.gasMass
    const newVx = (aTotalMass * a.vx + bTotalMass * b.vx) / totalMass
    const newVy = (aTotalMass * a.vy + bTotalMass * b.vy) / totalMass

    // Keep the larger rock (by solid mass), remove the smaller
    const [keeper, removed] = a.mass >= b.mass ? [a, b] : [b, a]

    // Position at center of mass (must calculate BEFORE updating mass!)
    // Use total mass (solid + gas) for center of mass calculation
    const keeperTotalMass = keeper.mass + keeper.gasMass
    const removedTotalMass = removed.mass + removed.gasMass
    keeper.x = (keeper.x * keeperTotalMass + removed.x * removedTotalMass) / totalMass
    keeper.y = (keeper.y * keeperTotalMass + removed.y * removedTotalMass) / totalMass

    // Blend colors based on solid mass (gas doesn't affect color)
    keeper.hue = (keeper.hue * keeper.mass + removed.hue * removed.mass) / totalSolidMass

    // Update keeper with merged properties
    keeper.vx = newVx
    keeper.vy = newVy
    keeper.mass = totalSolidMass
    keeper.gasMass = totalGasMass
    keeper.update()

    // Update grid: remove merged rock, update keeper's cell if moved
    removed.removed = true
    this.removeFromGrid(removed)
    this.updateRockCell(keeper)
  }

  get stats() {
    let totalSolidMass = 0
    let totalGasMass = 0
    let activeRocks = 0
    let largestMass = 0
    let largestRock = null

    for (const rock of this.rocks) {
      if (rock.removed) continue
      activeRocks++
      totalSolidMass += rock.mass
      totalGasMass += rock.gasMass
      const rockTotalMass = rock.mass + rock.gasMass
      if (rockTotalMass > largestMass) {
        largestMass = rockTotalMass
        largestRock = rock
      }
    }

    // Remaining gas in nebula
    let remainingGas = 0
    for (let i = 0; i < this.gasGrid.length; i++) {
      remainingGas += this.gasGrid[i]
    }

    // Convert to Earth masses
    const largestEarthMass = largestMass / this.earthMass
    const largestDist = largestRock ? Math.sqrt(largestRock.x ** 2 + largestRock.y ** 2) : 0

    return {
      rocks: activeRocks,
      totalMass: totalSolidMass + totalGasMass,  // Raw number for formatting
      totalGasMass: totalGasMass,
      remainingGas: remainingGas,
      largestMass: this.formatEarthMass(largestEarthMass),
      largestDist: largestDist.toFixed(0),  // millions of km
      largestRock,
      collisions: this.collisions,
      merges: this.merges,
      years: (this.simTime / this.earthYear).toFixed(0)
    }
  }

  // Format wall clock runtime as HH:MM:SS or MM:SS
  formatRuntime() {
    const elapsed = Math.floor((Date.now() - this.startWallTime) / 1000)
    const hours = Math.floor(elapsed / 3600)
    const minutes = Math.floor((elapsed % 3600) / 60)
    const seconds = elapsed % 60
    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
    }
    return `${minutes}:${seconds.toString().padStart(2, '0')}`
  }

  // Format mass in Earth masses with appropriate precision
  formatEarthMass(earthMasses) {
    if (earthMasses >= 1) {
      return earthMasses.toFixed(2) + " M⊕"
    } else if (earthMasses >= 0.01) {
      return earthMasses.toFixed(3) + " M⊕"
    } else {
      return (earthMasses * 1000).toFixed(2) + " mM⊕"  // milli-Earth masses
    }
  }

  // Convert simulation mass to Earth masses
  toEarthMass(mass) {
    return mass / this.earthMass
  }

  getTopRocks(n = 25) {
    return this.rocks
      .filter(r => !r.removed)
      .sort((a, b) => b.totalMass - a.totalMass)
      .slice(0, n)
  }

  serialize() {
    return {
      rocks: this.rocks.filter(r => !r.removed).map(r => ({
        x: r.x, y: r.y, vx: r.vx, vy: r.vy,
        mass: r.mass, gasMass: r.gasMass, hue: r.hue,
        trail: r.trail.length > 0 ? r.trail : undefined
      })),
      gasGrid: Array.from(this.gasGrid),  // Convert Float32Array to regular array for JSON
      initialGasMass: this.initialGasMass,
      simTime: this.simTime,
      startWallTime: this.startWallTime,
      collisions: this.collisions,
      merges: this.merges,
      maxMass: this.maxMass
    }
  }

  restore(state) {
    // Clear existing rocks and grid
    this.rocks = []
    for (let i = 0; i < this.grid.length; i++) {
      this.grid[i].length = 0
    }

    // Restore rocks
    for (const r of state.rocks) {
      const rock = new Rock(r.x, r.y, r.vx, r.vy, r.mass)
      rock.gasMass = r.gasMass || 0
      rock.hue = r.hue
      if (r.trail) rock.trail = r.trail
      this.rocks.push(rock)
      // Track max total mass
      if (rock.totalMass > this.maxMass) this.maxMass = rock.totalMass
    }

    // Restore gas grid
    if (state.gasGrid) {
      for (let i = 0; i < state.gasGrid.length && i < this.gasGrid.length; i++) {
        this.gasGrid[i] = state.gasGrid[i]
      }
      // Restore or calculate initialGasMass
      if (state.initialGasMass) {
        this.initialGasMass = state.initialGasMass
      } else {
        // Old save - calculate from gas in grid + gas in rocks
        let totalGas = 0
        for (let i = 0; i < this.gasGrid.length; i++) totalGas += this.gasGrid[i]
        for (const rock of this.rocks) totalGas += rock.gasMass
        this.initialGasMass = totalGas
      }
    } else {
      // Old save without gas - reinitialize
      this.initializeGas()
    }

    // Restore stats
    this.simTime = state.simTime || 0
    this.startWallTime = state.startWallTime || Date.now()
    this.collisions = state.collisions || 0
    this.merges = state.merges || 0
    this.maxMass = state.maxMass || 0

    // Rebuild grid
    this.gridBuilt = false
  }
}
