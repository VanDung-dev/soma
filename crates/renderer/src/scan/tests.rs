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
        [0, 1, 2],
        [0, 2, 3],
        [4, 5, 6],
        [4, 6, 7],
        [0, 4, 7],
        [0, 7, 3],
        [1, 5, 6],
        [1, 6, 2],
        [0, 1, 5],
        [0, 5, 4],
        [3, 2, 6],
        [3, 6, 7],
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
        },
        AxialSurface {
            tone: 150,
            tissue: TissueKind::Vascular,
            triangles: box_mesh([0.02, 0.07], [-0.02, 0.02], [-0.03, 0.03]),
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
    };
    let small = AxialSurface {
        tone: 60,
        tissue: TissueKind::Vascular,
        triangles: box_mesh([-0.2, 0.2], [-0.5, 0.5], [-0.2, 0.2]),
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
        },
        AxialSurface {
            tone: 150,
            tissue: TissueKind::Bone,
            triangles: box_mesh([-0.8, -0.2], [-0.5, 0.5], [-0.3, 0.3]),
        },
        AxialSurface {
            tone: 150,
            tissue: TissueKind::Vascular,
            triangles: box_mesh([0.2, 0.8], [-0.5, 0.5], [-0.3, 0.3]),
        },
    ];
    let frame = AxialFrame::new(bounds);
    let candidates = || [1, 2].into_iter().map(|index| (index, &surfaces[index]));
    let section = AxialSection::from_surfaces(frame, 0.0, candidates());
    let image = AxialImage::from_section(100, frame, &section, surfaces.len());
    assert_eq!(image.pick(0.7, 0.5), Some(1));
    assert_eq!(image.pick(0.3, 0.5), Some(2));
    assert_eq!(image.markers()[0], None);
    let projection = AxialProjection::from_surfaces(100, frame, candidates()).render(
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
