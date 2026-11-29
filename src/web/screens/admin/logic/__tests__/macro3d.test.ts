import { describe, expect, it } from 'vitest'
import { BRAIN_CAM_2D, BRAIN_CAM_3D, blendMacroCamera, elevationOf, projectBoard3D, projectPoly3D, samplePoly3D } from '../macro3d'

describe('3D macro obsidian perspective projection', () => {
  it('makes closer foreground points larger than distant horizon points under 3D tilt', () => {
    const near = projectBoard3D(0, 0.5, 0, BRAIN_CAM_3D, 0, 0, 1200, 800)
    const far = projectBoard3D(0, -0.5, 0, BRAIN_CAM_3D, 0, 0, 1200, 800)
    expect({
      nearLarger: near.scale > far.scale,
      nearCloserDepth: near.depth < far.depth,
      nearLowerOnScreen: near.y > far.y,
    }).toEqual({ nearLarger: true, nearCloserDepth: true, nearLowerOnScreen: true })
  })

  it('lifts elevated nodes vertically above their surface pad in 3D and brings them closer in top-down perspective', () => {
    const pad3d = projectBoard3D(0.1, 0.1, 0, BRAIN_CAM_3D, 0, 0, 1200, 800)
    const top3d = projectBoard3D(0.1, 0.1, elevationOf('city'), BRAIN_CAM_3D, 0, 0, 1200, 800)
    const centerPad2d = projectBoard3D(0, 0, 0, BRAIN_CAM_2D, 0, 0, 1200, 800)
    const centerTop2d = projectBoard3D(0, 0, elevationOf('city'), BRAIN_CAM_2D, 0, 0, 1200, 800)
    expect({
      liftedUpIn3D: top3d.y < pad3d.y - 8,
      centeredIn2D: Math.abs(centerTop2d.y - centerPad2d.y) < 1e-4 && centerTop2d.scale > centerPad2d.scale,
      cityHigherThanFact: elevationOf('city') > elevationOf('fact'),
      activeHigher: elevationOf('unit', true) > elevationOf('unit', false),
    }).toEqual({ liftedUpIn3D: true, centeredIn2D: true, cityHigherThanFact: true, activeHigher: true })
  })

  it('blends smoothly between flat 2D and tilted 3D cameras and samples projected traces cleanly', () => {
    const mid = blendMacroCamera(BRAIN_CAM_2D, BRAIN_CAM_3D, 0.5)
    const poly = projectPoly3D(
      [
        { x: -0.4, y: 0 },
        { x: 0, y: 0 },
        { x: 0.4, y: 0.2 },
      ],
      mid,
      0,
      0,
      1000,
      700,
    )
    expect({
      midPitch: mid.pitch === BRAIN_CAM_3D.pitch * 0.5,
      startMatches: samplePoly3D(poly, 0),
      endMatches: samplePoly3D(poly, 1),
    }).toEqual({
      midPitch: true,
      startMatches: poly.pts[0],
      endMatches: poly.pts[2],
    })
  })
})
