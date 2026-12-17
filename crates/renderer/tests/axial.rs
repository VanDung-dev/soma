use renderer::{AxialFrame, AxialImage, AxialSurface, Bounds};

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
            triangles,
        }],
    );
    assert_eq!(image.pick(0.5, 0.5), None);
    assert_eq!(image.pick(0.23, 0.5), Some(0));
    assert_eq!(image.pick(1.0, 0.5), None);
    let [x, y] = image.markers()[0].expect("Marker on the surrounding tissue");
    assert_eq!(image.pick(x, y), Some(0));
}
