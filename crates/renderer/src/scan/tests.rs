use crate::{
    AxialFrame, AxialImage, AxialProjection, AxialRegionLimits, AxialSection, AxialSurface, Bounds,
    Camera, ImagingTechnique, SlicePlane, TissueKind,
};

fn box_mesh(x: [f32; 2], y: [f32; 2], z: [f32; 2]) -> Vec<[glam::Vec3; 3]> {
    let vertices = [
        [x[0], y[0], z[0]],
        [x[1], y[0], z[0]],
        [x[1], y[1], z[0]],
        [x[0], y[1], z[0]],
        [x[0], y[0], z[1]],
        [x[1], y[0], z[1]],
        [x[1], y[1], z[1]],
        [x[0], y[1], z[1]],
    ];
    [
        [0, 2, 1],
        [0, 3, 2],
        [4, 5, 6],
        [4, 6, 7],
        [0, 4, 7],
        [0, 7, 3],
        [1, 6, 5],
        [1, 2, 6],
        [0, 1, 5],
        [0, 5, 4],
        [3, 6, 2],
        [3, 7, 6],
    ]
    .map(|face| face.map(|index| vertices[index].into()))
    .into()
}

fn frame() -> AxialFrame {
    AxialFrame::new(Bounds {
        min: [-2.0, -1.0, -2.0].into(),
        max: [2.0, 1.0, 2.0].into(),
    })
}

#[test]
fn axial_position_runs_from_superior_to_inferior_and_changes_visible_structures() {
    let frame = frame();
    let surfaces = [AxialSurface {
        tone: 180,
        tissue: TissueKind::Soft,
        triangles: box_mesh([-1.0, 1.0], [0.3, 1.0], [-1.0, 1.0]),
        lumen: Vec::new(),
    }];
    assert!(frame.level(0) > frame.level(50) && frame.level(50) > frame.level(100));
    let upper = AxialImage::render(80, frame, frame.level(15), &surfaces);
    assert_eq!(upper.pick(0.5, 0.5), Some(0));
    let lower = AxialImage::render(80, frame, frame.level(85), &surfaces);
    assert_eq!(lower.pick(0.5, 0.5), None);
    assert_eq!(lower.markers(), &[None]);
}

#[test]
fn slice_endpoints_clear_the_region_in_every_view() {
    let bounds = Bounds {
        min: [-1.0, -2.0, -3.0].into(),
        max: [2.0, 4.0, 1.0].into(),
    };
    let surfaces = [AxialSurface {
        tone: 180,
        tissue: TissueKind::Soft,
        triangles: box_mesh([-1.0, 2.0], [-2.0, 4.0], [-3.0, 1.0]),
        lumen: Vec::new(),
    }];
    for plane in SlicePlane::ALL {
        let frame = AxialFrame::for_plane(bounds, plane);
        let [near, far] = frame.depth_range();
        assert!(frame.level(0) > far && frame.level(1) < far);
        assert!(frame.level(100) < near && frame.level(99) > near);
        for position in [0, 100] {
            let level = frame.level(position);
            let section = AxialSection::new(frame, level, &surfaces);
            assert!(section.patches().is_empty());
            let image = AxialImage::from_section(80, frame, &section, surfaces.len());
            assert_eq!(image.markers(), &[None]);
        }
    }
}

#[test]
fn axial_raster_keeps_holes_and_places_markers_on_pickable_pixels() {
    let mut triangles = box_mesh([-1.5, 1.5], [-1.0, 1.0], [-1.5, 1.5]);
    triangles.extend(box_mesh([-0.6, 0.6], [-1.0, 1.0], [-0.6, 0.6]));
    let image = AxialImage::render(
        80,
        frame(),
        0.0,
        &[AxialSurface {
            tone: 180,
            tissue: TissueKind::Soft,
            triangles,
            lumen: Vec::new(),
        }],
    );
    assert_eq!(image.pick(0.5, 0.5), None);
    assert_eq!(image.pick(0.23, 0.5), Some(0));
    assert_eq!(image.pick(1.0, 0.5), None);
    let [x, y] = image.markers()[0].expect("Marker on the surrounding tissue");
    assert_eq!(image.pick(x, y), Some(0));
}

#[test]
fn anatomical_planes_cut_and_project_the_same_asymmetric_structure() {
    let bounds = Bounds {
        min: [-2.0; 3].into(),
        max: [2.0; 3].into(),
    };
    let surfaces = [AxialSurface {
        tone: 180,
        tissue: TissueKind::Soft,
        triangles: box_mesh([0.5, 1.1], [0.4, 1.0], [0.8, 1.4]),
        lumen: Vec::new(),
    }];
    for (plane, level, point, mirrored) in [
        (SlicePlane::Axial, 0.7, [0.32, 0.25], [0.68, 0.25]),
        (SlicePlane::AxialInferior, 0.7, [0.68, 0.25], [0.32, 0.25]),
        (SlicePlane::Coronal, 1.1, [0.68, 0.34], [0.68, 0.66]),
        (
            SlicePlane::CoronalPosterior,
            1.1,
            [0.32, 0.34],
            [0.32, 0.66],
        ),
        (SlicePlane::Sagittal, -0.8, [0.25, 0.34], [0.75, 0.34]),
        (SlicePlane::SagittalRight, -0.8, [0.75, 0.34], [0.25, 0.34]),
    ] {
        let frame = AxialFrame::for_plane(bounds, plane);
        let image = AxialImage::render(80, frame, level, &surfaces);
        assert_eq!(image.pick(point[0], point[1]), Some(0), "{plane:?}");
        assert_eq!(image.pick(mirrored[0], mirrored[1]), None);
        let [x, y] = image.markers()[0].expect("Visible marker on each plane");
        assert_eq!(image.pick(x, y), Some(0));
        assert_eq!(
            AxialImage::render(80, frame, frame.level(0), &surfaces).pick(point[0], point[1]),
            None
        );
    }
}

#[test]
fn projection_distinguishes_tissue_contrast_and_respects_the_same_cutting_plane() {
    let bounds = Bounds {
        min: [-0.1; 3].into(),
        max: [0.1; 3].into(),
    };
    let surfaces = [
        AxialSurface {
            tone: 150,
            tissue: TissueKind::Soft,
            triangles: box_mesh([-0.07, -0.02], [-0.04, 0.06], [-0.03, 0.03]),
            lumen: Vec::new(),
        },
        AxialSurface {
            tone: 150,
            tissue: TissueKind::Vascular,
            triangles: box_mesh([0.02, 0.07], [-0.02, 0.02], [-0.03, 0.03]),
            lumen: Vec::new(),
        },
    ];
    let projection = AxialProjection::new(80, AxialFrame::new(bounds), &surfaces);
    let radiograph = projection.render(ImagingTechnique::Radiograph, &surfaces, None);
    let cut = projection.render(ImagingTechnique::Radiograph, &surfaces, Some(0.0));
    let angiogram = projection.render(ImagingTechnique::Angiography, &surfaces, None);
    let mammogram = projection.render(ImagingTechnique::Mammogram, &surfaces, None);
    let soft_pixel = 40 * 80 + 55;
    let vessel_pixel = 40 * 80 + 23;
    assert_eq!(radiograph.pick(0.7, 0.5), Some(0));
    assert_eq!(radiograph.pick(0.3, 0.5), Some(1));
    assert!(cut.tones().unwrap()[soft_pixel] < radiograph.tones().unwrap()[soft_pixel]);
    assert!(mammogram.tones().unwrap()[soft_pixel] > radiograph.tones().unwrap()[soft_pixel]);
    assert!(angiogram.tones().unwrap()[vessel_pixel] > angiogram.tones().unwrap()[soft_pixel]);
    assert_eq!(angiogram.pick(0.7, 0.5), None);
    assert_eq!(angiogram.pick(0.3, 0.5), Some(1));
    assert_eq!(angiogram.largest_markers(16), vec![1]);
    assert_ne!(
        ImagingTechnique::Ct.slice_tone(&surfaces[0]),
        ImagingTechnique::Mri.slice_tone(&surfaces[0]),
    );
}

#[test]
fn projection_tones_do_not_depend_on_model_units() {
    let techniques = [
        ImagingTechnique::Radiograph,
        ImagingTechnique::Angiography,
        ImagingTechnique::Mammogram,
    ];
    let render = |meters_per_unit: f32| {
        let units = |value: f32| value / meters_per_unit;
        let frame = AxialFrame::new(Bounds {
            min: [units(-0.1); 3].into(),
            max: [units(0.1); 3].into(),
        });
        let surfaces = [
            (TissueKind::Bone, [-0.07, -0.02]),
            (TissueKind::Vascular, [0.02, 0.07]),
        ]
        .map(|(tissue, x)| AxialSurface {
            tone: 150,
            tissue,
            triangles: box_mesh(
                x.map(units),
                [-0.04, 0.06].map(units),
                [-0.03, 0.03].map(units),
            ),
            lumen: Vec::new(),
        });
        let projection = AxialProjection::from_surfaces(
            80,
            frame,
            meters_per_unit,
            false,
            surfaces.iter().enumerate(),
        );
        techniques.map(|technique| {
            projection
                .render(technique, &surfaces, Some(0.0))
                .tones()
                .unwrap()
                .to_vec()
        })
    };
    for (meters, inches) in render(1.0).into_iter().zip(render(0.0254)) {
        assert!(meters.iter().any(|&tone| tone > 19));
        assert!(meters.iter().zip(&inches).all(|(a, b)| a.abs_diff(*b) <= 1));
    }
}

#[test]
fn projection_does_not_fill_open_sheets_or_membranes() {
    let bounds = Bounds {
        min: [-0.1; 3].into(),
        max: [0.1; 3].into(),
    };
    let closed = box_mesh([-0.01, 0.01], [-0.08, 0.08], [-0.08, 0.08]);
    let sheet = [&closed[..4], &closed[6..8]].concat();
    let [solid, sheet, membrane] = [
        (closed.clone(), TissueKind::Soft),
        (sheet, TissueKind::Soft),
        (closed, TissueKind::Membrane),
    ]
    .map(|(triangles, tissue)| {
        let surfaces = [AxialSurface {
            tone: 150,
            tissue,
            triangles,
            lumen: Vec::new(),
        }];
        let frame = AxialFrame::for_plane(bounds, SlicePlane::Coronal);
        let image = AxialProjection::new(80, frame, &surfaces).render(
            ImagingTechnique::Radiograph,
            &surfaces,
            None,
        );
        assert_eq!(image.pick(0.5, 0.5), Some(0));
        image.tones().unwrap()[40 * 80 + 40]
    });
    assert!(solid > 100, "{solid}");
    for tone in [sheet, membrane] {
        assert!(tone > 19 && tone < 30, "{tone}");
    }
}

#[test]
fn section_fills_split_outlines_only_within_one_tissue() {
    let solid = box_mesh([-1.0, 1.0], [-1.0, 1.0], [-1.0, 1.0]);
    let wall = |range: std::ops::Range<usize>, shift: f32| -> Vec<[glam::Vec3; 3]> {
        solid[range]
            .iter()
            .map(|face| face.map(|point| point + glam::Vec3::X * shift))
            .collect()
    };
    let shaft = [wall(0..6, 0.0), wall(8..12, 0.0)].concat();
    let fin = vec![
        [[-1.0, -1.0, 1.0], [-1.0, 1.0, 1.0], [-1.6, -1.0, 1.4]].map(glam::Vec3::from),
        [[-1.6, -1.0, 1.4], [-1.0, 1.0, 1.0], [-1.6, 1.0, 1.4]].map(glam::Vec3::from),
    ];
    let filled = |pieces: &[(TissueKind, &[[glam::Vec3; 3]])]| {
        let surfaces: Vec<_> = pieces
            .iter()
            .map(|&(tissue, triangles)| AxialSurface {
                tone: 150,
                tissue,
                triangles: triangles.to_vec(),
                lumen: Vec::new(),
            })
            .collect();
        AxialImage::render(80, frame(), 0.0, &surfaces).pick(0.45, 0.5)
    };
    use TissueKind::{Bone, Soft};
    let cap = wall(6..8, 0.0);
    assert_eq!(filled(&[(Bone, &shaft)]), None);
    assert_eq!(filled(&[(Bone, &shaft), (Bone, &cap)]), Some(0));
    assert_eq!(filled(&[(Bone, &shaft), (Soft, &cap)]), None);
    let apart = wall(6..8, 0.004);
    assert_eq!(filled(&[(Bone, &shaft), (Bone, &apart)]), Some(0));
    let distant = wall(6..8, 0.8);
    assert_eq!(filled(&[(Bone, &shaft), (Bone, &distant)]), None);
    assert_eq!(
        filled(&[(Bone, &shaft), (Bone, &cap), (Bone, &fin)]),
        Some(0)
    );
    let partition = vec![
        [[1.0, -1.0, -1.0], [1.0, 1.0, -1.0], [-1.0, -1.0, 1.0]].map(glam::Vec3::from),
        [[-1.0, -1.0, 1.0], [1.0, 1.0, -1.0], [-1.0, 1.0, 1.0]].map(glam::Vec3::from),
    ];
    let first = [wall(0..2, 0.0), wall(4..6, 0.0)].concat();
    let second = [wall(2..4, 0.0), wall(6..8, 0.0)].concat();
    assert_eq!(
        filled(&[(Bone, &first), (Bone, &second), (Bone, &partition)]),
        Some(0)
    );
}

#[test]
fn section_fills_the_body_inside_skin_that_does_not_close() {
    let skin = box_mesh([-1.0, 1.0], [-1.0, 1.0], [-1.0, 1.0])[..6].to_vec();
    let fat = box_mesh([-0.9, -0.8], [-1.0, 1.0], [-0.9, -0.8]);
    let picks = |outer| {
        let surfaces =
            [(outer, &skin), (TissueKind::Fat, &fat)].map(|(tissue, triangles)| AxialSurface {
                tone: 150,
                tissue,
                triangles: triangles.clone(),
                lumen: Vec::new(),
            });
        let image = AxialImage::render(80, frame(), 0.0, &surfaces);
        [image.pick(0.5, 0.5), image.pick(0.05, 0.05)]
    };
    assert_eq!(picks(TissueKind::Skin), [Some(1), None]);
    assert_eq!(picks(TissueKind::Membrane), [None, None]);
}

#[test]
fn section_fills_the_airway_inside_its_open_lining_in_every_view() {
    let reversed = |mut mesh: Vec<[glam::Vec3; 3]>| {
        mesh.iter_mut().for_each(|triangle| triangle.swap(1, 2));
        mesh
    };
    let shape = |size: f32| box_mesh([-size, size], [-size, size], [-size, size]);
    let lining = reversed(shape(0.6))[1..].to_vec();
    let pieces = [
        (TissueKind::Skin, shape(1.8)),
        (TissueKind::Membrane, shape(1.2)),
        (TissueKind::Airway, lining.clone()),
    ];
    let bounds = Bounds {
        min: [-2.0; 3].into(),
        max: [2.0; 3].into(),
    };
    let surfaces = pieces.map(|(tissue, triangles)| AxialSurface {
        tone: 150,
        tissue,
        triangles,
        lumen: Vec::new(),
    });
    for plane in SlicePlane::ALL {
        let frame = AxialFrame::for_plane(bounds, plane);
        let image = AxialImage::render(80, frame, 0.1, &surfaces);
        assert_eq!(image.pick(0.45, 0.55), Some(2), "{plane:?}");
        assert_eq!(image.pick(0.5, 0.28), Some(1), "{plane:?}");
    }
    let solid = AxialSurface {
        tone: 150,
        tissue: TissueKind::Airway,
        triangles: reversed(lining),
        lumen: Vec::new(),
    };
    let frame = AxialFrame::for_plane(bounds, SlicePlane::Axial);
    assert_eq!(
        AxialImage::render(80, frame, 0.1, &[solid]).pick(0.45, 0.55),
        None
    );
}

#[test]
fn slices_separate_fat_soft_tissue_and_bone_whatever_their_color() {
    let tone = |technique: ImagingTechnique, tissue, tone| {
        technique.slice_tone(&AxialSurface {
            tone,
            tissue,
            triangles: Vec::new(),
            lumen: Vec::new(),
        })
    };
    for color in [48, 140, 232] {
        let [fat, soft, bone] = [TissueKind::Fat, TissueKind::Soft, TissueKind::Bone];
        let ct = |tissue| tone(ImagingTechnique::Ct, tissue, color);
        assert!(ct(fat) + 30 <= ct(soft) && ct(soft) + 60 <= ct(bone));
        assert!(ct(TissueKind::Airway) < ct(fat) && ct(fat) < ct(TissueKind::Fluid));
        assert!(ct(TissueKind::Fluid) < ct(soft));
        let mri = |tissue| tone(ImagingTechnique::Mri, tissue, color);
        assert!(mri(bone) + 30 <= mri(soft) && mri(soft) + 20 <= mri(fat));
    }
}

#[test]
fn projection_joins_touching_open_pieces_but_not_distant_ones() {
    let bounds = Bounds {
        min: [-0.1; 3].into(),
        max: [0.1; 3].into(),
    };
    let solid = box_mesh([-0.05, 0.05], [-0.05, 0.05], [-0.08, 0.02]);
    let cap = solid[2..4].to_vec();
    let shaft = [&solid[..2], &solid[4..]].concat();
    let distant = box_mesh([-0.05, 0.05], [-0.05, 0.05], [0.06, 0.08])[2..4].to_vec();
    let frame = AxialFrame::for_plane(bounds, SlicePlane::Coronal);
    let tone = |pieces: &[&Vec<[glam::Vec3; 3]>]| {
        let surfaces: Vec<_> = pieces
            .iter()
            .map(|&triangles| AxialSurface {
                tone: 150,
                tissue: TissueKind::Bone,
                triangles: triangles.clone(),
                lumen: Vec::new(),
            })
            .collect();
        AxialProjection::new(80, frame, &surfaces)
            .render(ImagingTechnique::Radiograph, &surfaces, None)
            .tones()
            .unwrap()[40 * 80 + 40]
    };
    let whole = tone(&[&solid]);
    assert!(whole > 200, "{whole}");
    assert_eq!(tone(&[&shaft, &cap]), whole);
    let apart = tone(&[&shaft, &distant]);
    assert!(apart < 40, "{apart}");
}

#[test]
fn projection_leaves_the_space_between_two_walls_empty() {
    let bounds = Bounds {
        min: [-0.1; 3].into(),
        max: [0.1; 3].into(),
    };
    let frame = AxialFrame::for_plane(bounds, SlicePlane::Coronal);
    let wall = |z| box_mesh([-0.05, 0.05], [-0.05, 0.05], z);
    let [front, back] = [wall([-0.08, -0.06]), wall([0.06, 0.08])];
    let outer = [&front[..2], &back[2..4]].concat();
    let inner = [front[2..4].to_vec(), back[..2].to_vec()];
    let tone = |pieces: Vec<Vec<[glam::Vec3; 3]>>, tissue| {
        let surfaces: Vec<_> = pieces
            .into_iter()
            .map(|triangles| AxialSurface {
                tone: 150,
                tissue,
                triangles,
                lumen: Vec::new(),
            })
            .collect();
        AxialProjection::new(80, frame, &surfaces)
            .render(ImagingTechnique::Radiograph, &surfaces, None)
            .tones()
            .unwrap()[40 * 80 + 40]
    };
    let bridge = wall([-0.08, 0.08]);
    let [first, second] = inner;
    assert_eq!(
        tone(vec![outer.clone(), first, second], TissueKind::Bone),
        tone(vec![front, back], TissueKind::Bone)
    );
    let halves = vec![outer[..2].to_vec(), outer[2..].to_vec()];
    assert_eq!(
        tone(halves.clone(), TissueKind::Brain),
        tone(vec![bridge.clone()], TissueKind::Brain)
    );
    assert!(tone(halves, TissueKind::Bone) < tone(vec![bridge], TissueKind::Bone));
}

#[test]
fn only_a_model_with_split_organs_joins_soft_halves_with_a_shared_rim() {
    let bounds = Bounds {
        min: [-0.1; 3].into(),
        max: [0.1; 3].into(),
    };
    let frame = AxialFrame::for_plane(bounds, SlicePlane::Coronal);
    let solid = box_mesh([-0.05, 0.05], [-0.05, 0.05], [-0.08, 0.08]);
    let tone = |pieces: &[&[[glam::Vec3; 3]]], split_organs| {
        let surfaces: Vec<_> = pieces
            .iter()
            .map(|triangles| AxialSurface {
                tone: 150,
                tissue: TissueKind::Soft,
                triangles: triangles.to_vec(),
                lumen: Vec::new(),
            })
            .collect();
        let pieces = surfaces.iter().enumerate();
        AxialProjection::from_surfaces(80, frame, 1.0, split_organs, pieces)
            .render(ImagingTechnique::Radiograph, &surfaces, None)
            .tones()
            .unwrap()[40 * 80 + 40]
    };
    let [front, back] = [
        &[&solid[..2], &solid[4..8]].concat(),
        &[&solid[2..4], &solid[8..]].concat(),
    ];
    let whole = tone(&[&solid], false);
    assert_eq!(tone(&[front, back], true), whole);
    assert!(tone(&[front, back], false) < whole / 2);
}

#[test]
fn projection_fills_a_curved_organ_wall_but_not_a_curved_sheet() {
    let bounds = Bounds {
        min: [-0.1; 3].into(),
        max: [0.1; 3].into(),
    };
    let frame = AxialFrame::for_plane(bounds, SlicePlane::Coronal);
    let slab = |z| box_mesh([-0.05, 0.05], [-0.05, 0.05], z);
    let [back, front] = [slab([-0.02, 0.0]), slab([0.0, 0.02])];
    let halves = vec![
        [&back[..2], &back[4..]].concat(),
        [&front[2..4], &front[4..]].concat(),
    ];
    let tone = |pieces: Vec<Vec<[glam::Vec3; 3]>>, tissue| {
        let surfaces: Vec<_> = pieces
            .into_iter()
            .map(|triangles| AxialSurface {
                tone: 150,
                tissue,
                triangles,
                lumen: Vec::new(),
            })
            .collect();
        AxialProjection::from_surfaces(80, frame, 1.0, true, surfaces.iter().enumerate())
            .render(ImagingTechnique::Radiograph, &surfaces, None)
            .tones()
            .unwrap()[40 * 80 + 40]
    };
    let whole = tone(vec![slab([-0.02, 0.02])], TissueKind::Organ);
    assert_eq!(tone(halves.clone(), TissueKind::Organ), whole);
    assert!(tone(halves, TissueKind::Soft) < whole);
}

#[test]
fn projection_counts_overlapping_bone_once_and_bridges_a_doubled_surface() {
    let bounds = Bounds {
        min: [-0.1; 3].into(),
        max: [0.1; 3].into(),
    };
    let frame = AxialFrame::for_plane(bounds, SlicePlane::Coronal);
    let bone = |z| box_mesh([-0.05, 0.05], [-0.05, 0.05], z);
    let tone = |pieces: Vec<Vec<[glam::Vec3; 3]>>| {
        let surfaces: Vec<_> = pieces
            .into_iter()
            .map(|triangles| AxialSurface {
                tone: 150,
                tissue: TissueKind::Bone,
                triangles,
                lumen: Vec::new(),
            })
            .collect();
        AxialProjection::new(80, frame, &surfaces)
            .render(ImagingTechnique::Radiograph, &surfaces, None)
            .tones()
            .unwrap()[40 * 80 + 40]
    };
    let whole = bone([-0.03, 0.03]);
    let doubled = [&bone([-0.03, -0.029]), &whole[2..4]].concat();
    assert_eq!(tone(vec![doubled]), tone(vec![whole.clone()]));
    let overlapping = vec![bone([-0.03, 0.01]), bone([-0.01, 0.03])];
    assert_eq!(tone(overlapping), tone(vec![whole]));
}

#[test]
fn region_limits_crop_slices_projections_and_boundary_faces() {
    let source = Bounds {
        min: [-2.0, -3.0, -2.0].into(),
        max: [2.0, 3.0, 2.0].into(),
    };
    let region = AxialRegionLimits {
        min: [None, Some(-0.5), None],
        max: [Some(0.5), Some(0.5), None],
        clip: None,
    }
    .resolve(source)
    .unwrap();
    assert_eq!(region.min.to_array(), [-2.0, -0.5, -2.0]);
    assert_eq!(region.max.to_array(), [0.5, 0.5, 2.0]);
    let surfaces = [AxialSurface {
        tone: 180,
        tissue: TissueKind::Soft,
        triangles: box_mesh([-1.0, 1.0], [-3.0, 3.0], [-1.0, 1.0]),
        lumen: Vec::new(),
    }];
    let frame = AxialFrame::for_plane(region, SlicePlane::Coronal);
    let image = AxialImage::render(100, frame, 0.0, &surfaces);
    assert_eq!(image.pick(0.60, 0.50), Some(0));
    assert_eq!(image.pick(0.97, 0.50), None);
    assert_eq!(image.pick(0.60, 0.20), None);
    let projection = AxialProjection::new(100, frame, &surfaces).render(
        ImagingTechnique::Radiograph,
        &surfaces,
        None,
    );
    assert_eq!(projection.pick(0.60, 0.50), Some(0));
    assert_eq!(projection.pick(0.97, 0.50), None);
    assert_eq!(projection.pick(0.60, 0.20), None);

    let axial = AxialFrame::for_plane(region, SlicePlane::Axial);
    let face = AxialImage::render(100, axial, region.min.y, &surfaces);
    assert_eq!(face.pick(0.40, 0.50), Some(0));
    assert_eq!(
        AxialImage::render(100, axial, -0.6, &surfaces).pick(0.40, 0.50),
        None
    );
    let projected = AxialProjection::new(100, axial, &surfaces).render(
        ImagingTechnique::Radiograph,
        &surfaces,
        None,
    );
    let pixel = 50 * 100 + 50;
    let uncropped = AxialProjection::new(100, AxialFrame::new(source), &surfaces).render(
        ImagingTechnique::Radiograph,
        &surfaces,
        None,
    );
    assert!(projected.tones().unwrap()[pixel] < uncropped.tones().unwrap()[pixel]);
    assert!(
        AxialRegionLimits {
            min: [None, Some(4.0), None],
            ..Default::default()
        }
        .resolve(source)
        .is_err()
    );
}

#[test]
fn slice_camera_and_projection_keep_the_same_side_and_orientation() {
    let bounds = Bounds {
        min: [-2.0; 3].into(),
        max: [2.0; 3].into(),
    };
    for plane in SlicePlane::ALL {
        let frame = AxialFrame::for_plane(bounds, plane);
        let [horizontal, vertical, _] = frame.basis();
        let normal = frame.view_normal();
        let [x, y, z, offset] = frame.clip_plane(0.0);
        assert_eq!([x, y, z], normal.to_array());
        assert_eq!(offset, 0.0);
        let surfaces = [normal, -normal].map(|center| AxialSurface {
            tone: 180,
            tissue: TissueKind::Soft,
            triangles: box_mesh(
                [center.x - 0.2, center.x + 0.2],
                [center.y - 0.2, center.y + 0.2],
                [center.z - 0.2, center.z + 0.2],
            ),
            lumen: Vec::new(),
        });
        let projection = AxialProjection::new(100, frame, &surfaces);
        let image = projection.render(ImagingTechnique::Radiograph, &surfaces, Some(0.0));
        assert_eq!(image.pick(0.5, 0.5), Some(1), "{plane:?}");

        let (yaw, pitch) = frame.camera_angles();
        let camera =
            Camera::layout_oriented(bounds, 1.0, [0.0, 0.0, 1.0, 1.0], yaw, pitch).unwrap();
        let project = camera.screen_projection();
        let center = project(glam::Vec3::ZERO).unwrap();
        let eye = glam::Vec3::new(
            yaw.sin() * pitch.cos(),
            pitch.sin(),
            yaw.cos() * pitch.cos(),
        );
        assert!(eye.dot(normal) > 0.999, "{plane:?}");
        assert!(project(horizontal).unwrap()[0] > center[0], "{plane:?}");
        assert!(project(vertical).unwrap()[1] < center[1], "{plane:?}");
    }
}

#[test]
fn section_geometry_preserves_closed_tissue_and_does_not_fill_open_surfaces() {
    let closed = AxialSurface {
        tone: 230,
        tissue: TissueKind::Soft,
        triangles: box_mesh([-1.0, 1.0], [-0.5, 0.5], [-1.0, 1.0]),
        lumen: Vec::new(),
    };
    let panel = |x| {
        [
            [[x, -0.5, -0.5], [x, 0.5, -0.5], [x, 0.5, 0.5]],
            [[x, -0.5, -0.5], [x, 0.5, 0.5], [x, -0.5, 0.5]],
        ]
        .map(|triangle| triangle.map(glam::Vec3::from))
    };
    let open = AxialSurface {
        tone: 255,
        tissue: TissueKind::Soft,
        triangles: panel(-0.8).into_iter().chain(panel(0.8)).collect(),
        lumen: Vec::new(),
    };
    let small = AxialSurface {
        tone: 60,
        tissue: TissueKind::Vascular,
        triangles: box_mesh([-0.2, 0.2], [-0.5, 0.5], [-0.2, 0.2]),
        lumen: Vec::new(),
    };
    let surfaces = [closed, open, small];
    let frame = frame();
    let section = AxialSection::new(frame, 0.0, &surfaces);
    assert_eq!(
        section
            .patches()
            .iter()
            .map(|patch| patch.surface)
            .collect::<Vec<_>>(),
        vec![0, 2, 1]
    );
    assert!(section.patches()[2].triangles.is_empty());
    assert!(!section.patches()[2].open_segments.is_empty());
    let image = AxialImage::from_section(100, frame, &section, surfaces.len());
    assert_eq!(image.pick(0.5, 0.5), Some(2));
    assert_eq!(image.pick(0.35, 0.5), Some(0));
    assert_eq!(image.pick(0.45, 0.5), Some(0));
    let [x, y] = image.markers()[1].expect("Marker on the actual open contour");
    assert_eq!(image.pick(x, y), Some(1));
}

#[test]
fn region_sections_and_projections_preserve_full_body_structure_indices() {
    let bounds = Bounds {
        min: [-1.0; 3].into(),
        max: [1.0; 3].into(),
    };
    let surfaces = [
        AxialSurface {
            tone: 150,
            tissue: TissueKind::Soft,
            triangles: box_mesh([2.0, 3.0], [-0.5, 0.5], [-0.5, 0.5]),
            lumen: Vec::new(),
        },
        AxialSurface {
            tone: 150,
            tissue: TissueKind::Bone,
            triangles: box_mesh([-0.8, -0.2], [-0.5, 0.5], [-0.3, 0.3]),
            lumen: Vec::new(),
        },
        AxialSurface {
            tone: 150,
            tissue: TissueKind::Vascular,
            triangles: box_mesh([0.2, 0.8], [-0.5, 0.5], [-0.3, 0.3]),
            lumen: Vec::new(),
        },
    ];
    let frame = AxialFrame::new(bounds);
    let candidates = || [1, 2].into_iter().map(|index| (index, &surfaces[index]));
    let section = AxialSection::from_surfaces(frame, 0.0, candidates());
    let image = AxialImage::from_section(100, frame, &section, surfaces.len());
    assert_eq!(image.pick(0.7, 0.5), Some(1));
    assert_eq!(image.pick(0.3, 0.5), Some(2));
    assert_eq!(image.markers()[0], None);
    let projection = AxialProjection::from_surfaces(100, frame, 1.0, false, candidates()).render(
        ImagingTechnique::Radiograph,
        &surfaces,
        None,
    );
    assert_eq!(projection.pick(0.7, 0.5), Some(1));
    assert_eq!(projection.pick(0.3, 0.5), Some(2));
    assert_eq!(projection.markers()[0], None);
}

#[test]
fn oblique_region_limits_clip_the_image_projection_and_boundary_cap() {
    let bounds = Bounds {
        min: [-1.0; 3].into(),
        max: [1.0; 3].into(),
    };
    let clip = AxialRegionLimits {
        clip: Some([1.0, -1.0, 0.0, 0.0]),
        ..Default::default()
    }
    .clipping_plane(bounds)
    .unwrap()
    .unwrap();
    let surfaces = [AxialSurface {
        tone: 150,
        tissue: TissueKind::Soft,
        triangles: box_mesh([-0.9, 0.9], [-0.8, 0.0], [-0.6, 0.6]),
        lumen: Vec::new(),
    }];
    let frame = AxialFrame::for_region(bounds, SlicePlane::Axial, Some(clip));
    let image = AxialImage::render(100, frame, -0.2, &surfaces);
    assert_eq!(image.pick(0.75, 0.5), Some(0));
    assert_eq!(image.pick(0.25, 0.5), None);
    let projection = AxialProjection::new(100, frame, &surfaces).render(
        ImagingTechnique::Radiograph,
        &surfaces,
        None,
    );
    assert_eq!(projection.pick(0.75, 0.5), Some(0));
    assert_eq!(projection.pick(0.25, 0.5), None);
    let boundary = AxialFrame::for_boundary(bounds, clip);
    let section = AxialSection::new(boundary, clip[3], &surfaces);
    assert!(!section.patches().is_empty());
    for triangle in &section.patches()[0].triangles {
        for &point in triangle {
            let world = boundary.world_point(point, clip[3]);
            assert!((world.x - world.y).abs() < 1e-6);
            assert!(world.abs().max_element() <= 1.00001);
        }
    }
}

#[test]
fn section_opens_or_fills_the_lumen_of_walled_and_single_layer_tubes() {
    let tube = |radius: f32, inward: bool| {
        let point = move |step: usize, y: f32| {
            let angle = step as f32 * std::f32::consts::TAU / 16.0;
            glam::Vec3::new(angle.cos() * radius, y, angle.sin() * radius)
        };
        (0..16).flat_map(move |step| {
            let [a, b, c, d] = [
                point(step, -1.0),
                point(step + 1, -1.0),
                point(step + 1, 1.0),
                point(step, 1.0),
            ];
            if inward {
                [[a, b, c], [a, c, d]]
            } else {
                [[a, c, b], [a, d, c]]
            }
        })
    };
    let render = |triangles, open: fn(&mut AxialSurface)| {
        let mut tube = AxialSurface {
            tone: 150,
            tissue: TissueKind::Bronchus,
            triangles,
            lumen: Vec::new(),
        };
        open(&mut tube);
        let image = AxialImage::render(100, frame(), 0.0, &[tube]);
        let sample = |x: usize| {
            let offset = 50 * 100 + x;
            (image.pixels()[offset], image.is_air(offset))
        };
        [sample(50), sample(50 + 20)]
    };
    let walled: Vec<_> = tube(1.0, false).chain(tube(0.8, true)).collect();
    let single: Vec<_> = tube(1.0, false).collect();
    let [air, wall] = [(1, true), (1, false)];
    let open = AxialSurface::find_lumen;
    assert_eq!(render(walled.clone(), open), [air, wall]);
    assert_eq!(render(single.clone(), open), [air, air]);
    let filled = AxialSurface::fill_lumen;
    assert_eq!(render(walled, filled), [wall, wall]);
    assert_eq!(render(single, filled), [wall, wall]);
}

#[test]
fn only_a_closed_inner_layer_of_skin_faces_inward() {
    let outer = box_mesh([-1.0, 1.0], [-1.0, 1.0], [-1.0, 1.0]);
    let inner = outer.iter().map(|&[a, b, c]| [a, c, b]).collect();
    let faces_inward = |triangles| {
        AxialSurface {
            tone: 0,
            tissue: TissueKind::Skin,
            triangles,
            lumen: Vec::new(),
        }
        .faces_inward(glam::Vec3::ZERO)
    };
    assert!(!faces_inward(outer));
    assert!(faces_inward(inner));
}
