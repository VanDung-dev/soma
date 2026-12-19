use renderer::{
    AxialFrame, AxialImage, AxialProjection, AxialSurface, Bounds, ImagingTechnique, SlicePlane,
    TissueKind,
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
        (SlicePlane::Axial, 0.7, [0.68, 0.25], [0.32, 0.25]),
        (SlicePlane::Coronal, 1.1, [0.68, 0.34], [0.68, 0.66]),
        (SlicePlane::Sagittal, -0.8, [0.25, 0.34], [0.75, 0.34]),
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
    let soft_pixel = 40 * 80 + 24;
    let vessel_pixel = 40 * 80 + 56;
    assert_eq!(radiograph.pick(0.3, 0.5), Some(0));
    assert_eq!(radiograph.pick(0.7, 0.5), Some(1));
    assert!(cut.tones().unwrap()[soft_pixel] < radiograph.tones().unwrap()[soft_pixel]);
    assert!(mammogram.tones().unwrap()[soft_pixel] > radiograph.tones().unwrap()[soft_pixel]);
    assert!(angiogram.tones().unwrap()[vessel_pixel] > angiogram.tones().unwrap()[soft_pixel]);
    assert_eq!(angiogram.pick(0.3, 0.5), None);
    assert_eq!(angiogram.pick(0.7, 0.5), Some(1));
    assert_eq!(angiogram.largest_markers(16), vec![1]);
    assert_ne!(
        ImagingTechnique::Ct.slice_tone(&surfaces[0]),
        ImagingTechnique::Mri.slice_tone(&surfaces[0]),
    );
}
