// Kant-Laplace nebular hypothesis simulation
// Rocks orbiting a sun, colliding and forming planets

export class Rock {
  static nextId = 0

  constructor(x, y, vx, vy, mass) {
    this.id = Rock.nextId++
    this.x = x
    this.y = y
    this.vx = vx
    this.vy = vy
    this.mass = mass
    this.radius = Math.cbrt(mass) * 3  // radius proportional to cube root of mass
    this.removed = false
    this.cellIndex = -1  // Current grid cell index
    this.trail = []  // Position history for orbit visualization
    this.trailMax = 5000  // Max trail length

    // Color based on initial distance from sun (hotter = more yellow, cooler = more blue)
    this.hue = 0
  }

  recordPosition() {
    this.trail.push({ x: this.x, y: this.y })
    if (this.trail.length > this.trailMax) {
      this.trail.shift()
    }
  }

  update() {
    this.radius = Math.cbrt(this.mass) * 3
  }
}

export class World {
  constructor(config = {}) {
    // Sun properties
    this.sunMass = config.sunMass || 100000
    this.sunRadius = config.sunRadius || 50

    // Gravitational constant (tuned for visual effect)
    this.G = config.G || 50

    // World bounds (for spatial hashing)
    this.worldRadius = config.worldRadius || 2000

    // Fixed grid for spatial hashing: 100x100 cells covering -2000 to 2000
    this.gridSize = 40  // 4000 / 100 = 40 units per cell
    this.gridWidth = 100
    this.gridOffset = this.worldRadius  // Convert -2000..2000 to 0..4000

    // Pre-allocate grid cells
    this.grid = new Array(this.gridWidth * this.gridWidth)
    for (let i = 0; i < this.grid.length; i++) {
      this.grid[i] = []
    }

    // Rocks
    this.rocks = []
    this.maxMass = 0  // Track largest rock for gravity influence radius

    // Stats
    this.collisions = 0
    this.merges = 0
    this.simTime = 0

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
    const minDist = config.minDist || 100   // Minimum distance from sun
    const maxDist = config.maxDist || 1800  // Maximum distance from sun
    const minSeparation = 5  // Minimum distance between rocks at start

    // Scale mass per rock to keep total mass constant (~3750 units = ~30 Earth masses)
    // 10k rocks is baseline with mass 0.15-0.6 per rock (15x higher for stronger microgravity)
    const massScale = 10000 / numRocks
    const baseMassMin = 0.15 * massScale
    const baseMassMax = 0.60 * massScale

    // Build grid as we place rocks to check for conflicts
    let placed = 0
    let attempts = 0
    const maxAttempts = numRocks * 10

    while (placed < numRocks && attempts < maxAttempts) {
      attempts++

      // Random distance from sun
      const r = minDist + Math.random() * (maxDist - minDist)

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

    // Grid is already built during initialization
    this.gridBuilt = true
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
        this.removeFromGrid(rock)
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
    // Influence radius based on largest rock: r = 22 * sqrt(maxMass)
    const maxInfluence = 22 * Math.sqrt(this.maxMass)
    const maxInfluenceSq = maxInfluence * maxInfluence
    const processed = new Set()  // Track merged pairs

    for (const rock of this.rocks) {
      if (rock.removed) continue

      // Skip rocks outside the grid (escaped rocks on elliptical orbits)
      if (Math.abs(rock.x) > this.worldRadius || Math.abs(rock.y) > this.worldRadius) continue

      const [cx, cy] = this.getCellCoords(rock.x, rock.y)

      // Position within cell
      const localX = (rock.x + this.gridOffset) - cx * this.gridSize
      const localY = (rock.y + this.gridOffset) - cy * this.gridSize

      // Determine which cells to check based on influence radius
      const checkLeft = localX < maxInfluence
      const checkRight = (this.gridSize - localX) < maxInfluence
      const checkUp = localY < maxInfluence
      const checkDown = (this.gridSize - localY) < maxInfluence

      const minCx = checkLeft ? cx - 1 : cx
      const maxCx = checkRight ? cx + 1 : cx
      const minCy = checkUp ? cy - 1 : cy
      const maxCy = checkDown ? cy + 1 : cy

      for (let ny = minCy; ny <= maxCy; ny++) {
        if (ny < 0 || ny >= this.gridWidth) continue
        for (let nx = minCx; nx <= maxCx; nx++) {
          if (nx < 0 || nx >= this.gridWidth) continue

          const cell = this.grid[ny * this.gridWidth + nx]
          for (const other of cell) {
            if (other === rock || other.removed) continue

            const ddx = other.x - rock.x
            const ddy = other.y - rock.y
            const distSq = ddx * ddx + ddy * ddy

            // Skip if beyond influence
            if (distSq > maxInfluenceSq) continue

            const dist = Math.sqrt(distSq)

            // Check for collision (with 50% margin to catch near-misses)
            const collisionDist = (rock.radius + other.radius) * 1.5
            if (dist < collisionDist) {
              // Avoid merging same pair twice (A→B and B→A)
              const pairKey = rock.id < other.id ? (rock.id << 16) | other.id : (other.id << 16) | rock.id
              if (!processed.has(pairKey)) {
                processed.add(pairKey)
                this.collisions++
                this.mergeRocks(rock, other)
              }
              continue  // Skip gravity for colliding rocks
            }

            // Softened gravity: a = G * m / (r² + ε²) prevents slingshot at close range
            const softening = 4  // ~typical collision radius
            const accel = this.G * other.mass / (distSq + softening * softening)

            // Apply acceleration toward other rock
            rock.vx += (ddx / dist) * accel * dt
            rock.vy += (ddy / dist) * accel * dt
          }
        }
      }
    }

    // Update positions and grid cells
    for (const rock of this.rocks) {
      if (rock.removed) continue

      rock.x += rock.vx * dt
      rock.y += rock.vy * dt
      this.updateRockCell(rock)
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

    // Conservation of momentum: m1*v1 + m2*v2 = (m1+m2)*v_new
    const totalMass = a.mass + b.mass
    if (totalMass > this.maxMass) this.maxMass = totalMass
    const newVx = (a.mass * a.vx + b.mass * b.vx) / totalMass
    const newVy = (a.mass * a.vy + b.mass * b.vy) / totalMass

    // Keep the larger rock, remove the smaller
    const [keeper, removed] = a.mass >= b.mass ? [a, b] : [b, a]

    // Position at center of mass (must calculate BEFORE updating mass!)
    const keeperMass = keeper.mass
    const removedMass = removed.mass
    keeper.x = (keeper.x * keeperMass + removed.x * removedMass) / totalMass
    keeper.y = (keeper.y * keeperMass + removed.y * removedMass) / totalMass

    // Blend colors based on mass
    keeper.hue = (keeper.hue * keeperMass + removed.hue * removedMass) / totalMass

    // Update keeper with merged properties
    keeper.vx = newVx
    keeper.vy = newVy
    keeper.mass = totalMass
    keeper.update()

    // Update grid: remove merged rock, update keeper's cell if moved
    removed.removed = true
    this.removeFromGrid(removed)
    this.updateRockCell(keeper)
  }

  get stats() {
    let totalMass = 0
    let activeRocks = 0
    let largestMass = 0
    let largestRock = null

    for (const rock of this.rocks) {
      if (rock.removed) continue
      activeRocks++
      totalMass += rock.mass
      if (rock.mass > largestMass) {
        largestMass = rock.mass
        largestRock = rock
      }
    }

    // Convert to Earth masses
    const largestEarthMass = largestMass / this.earthMass
    const largestDist = largestRock ? Math.sqrt(largestRock.x ** 2 + largestRock.y ** 2) : 0

    return {
      rocks: activeRocks,
      totalMass: totalMass.toFixed(1),
      largestMass: this.formatEarthMass(largestEarthMass),
      largestDist: largestDist.toFixed(0),  // millions of km
      largestRock,
      collisions: this.collisions,
      merges: this.merges,
      years: (this.simTime / this.earthYear).toFixed(0)
    }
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
      .sort((a, b) => b.mass - a.mass)
      .slice(0, n)
  }

  serialize() {
    return {
      rocks: this.rocks.filter(r => !r.removed).map(r => ({
        x: r.x, y: r.y, vx: r.vx, vy: r.vy,
        mass: r.mass, hue: r.hue,
        trail: r.trail.length > 0 ? r.trail : undefined
      })),
      simTime: this.simTime,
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
      rock.hue = r.hue
      if (r.trail) rock.trail = r.trail
      this.rocks.push(rock)
    }

    // Restore stats
    this.simTime = state.simTime || 0
    this.collisions = state.collisions || 0
    this.merges = state.merges || 0
    this.maxMass = state.maxMass || 0

    // Rebuild grid
    this.gridBuilt = false
  }
}
