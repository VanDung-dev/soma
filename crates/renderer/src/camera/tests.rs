use crate::{Bounds, Camera};
use glam::Vec3;

#[test]
fn structure_label_projects_with_the_camera_and_hides_behind_it() {
    let mut camera = Camera::new(Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    });
    let point = camera.target() + Vec3::new(0.4, 0.2, 0.0);
    let before = camera.screen_projection()(point).unwrap();
    assert!(before[0] > 0.5 && before[1] < 0.5);
    camera.rotate(1.0, -0.3).unwrap();
    let project = camera.screen_projection();
    let after = project(point).unwrap();
    assert_ne!(before, after);
    assert!(project(camera.eye() * 2.0 - camera.target()).is_none());
}

#[test]
fn viewport_alignment_moves_composition_without_changing_the_authored_pose() {
    let mut camera = Camera::new(Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    });
    camera.rotate(0.4, -0.2).unwrap();
    camera.pan(0.1, 0.2).unwrap();
    for frame in [[0.2, 0.1, 0.5, 0.6], [0.01, 0.2, 0.9, 0.7]] {
        camera.reframe(frame).unwrap();
        let pose = serde_json::to_value(camera.pose()).unwrap();
        camera.align_viewport();
        assert_eq!(serde_json::to_value(camera.pose()).unwrap(), pose);
        let point = camera.matrix().project_point3(camera.target());
        let pan = camera.pose().pan;
        assert!((point.x - (2.0 * frame[0] + frame[2] - 1.0 + pan[0] * frame[2])).abs() < 1e-5);
        assert!((point.y - (1.0 - 2.0 * frame[1] - frame[3] + pan[1] * frame[3])).abs() < 1e-5);
    }
}

#[test]
fn saved_camera_poses_restore_rotation_zoom_and_pan_across_viewports() {
    let bounds = Bounds {
        min: Vec3::splat(-2.0),
        max: Vec3::splat(2.0),
    };
    let frame = [0.04, 0.04, 0.92, 0.92];
    let mut camera = Camera::new(bounds);
    camera.resize(700, 800);
    camera.focus(bounds, frame).unwrap();
    camera.rotate(-0.8, 0.4).unwrap();
    camera.zoom_at(0.3, 0.6, 0.7).unwrap();
    camera.pan(0.1, -0.2).unwrap();
    let pose = camera.pose();
    let matrix = camera.matrix();
    let encoded = serde_json::to_string(&pose).unwrap();
    let decoded = serde_json::from_str(&encoded).unwrap();
    camera.reset();
    camera.apply_pose(&decoded).unwrap();
    assert!(matrix.abs_diff_eq(camera.matrix(), 1e-5));
    camera.resize(320, 240);
    camera.reframe(frame).unwrap();
    camera.apply_pose(&decoded).unwrap();
    let restored = camera.pose();
    assert_eq!(pose.target, restored.target);
    assert_eq!(pose.yaw, restored.yaw);
    assert_eq!(pose.pitch, restored.pitch);
    assert!((pose.distance - restored.distance).abs() < 1e-5);
    assert_eq!(pose.pan, restored.pan);
    assert!(camera.matrix().is_finite());
}

#[test]
fn invalid_saved_camera_poses_leave_the_camera_unchanged() {
    let mut camera = Camera::new(Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    });
    let before = camera.matrix();
    for value in [f32::NAN, f32::INFINITY, -1.0, 0.0, 1e20] {
        let mut pose = camera.pose();
        pose.distance = value;
        assert!(camera.apply_pose(&pose).is_err());
        assert_eq!(camera.matrix(), before);
    }
    let mut pose = camera.pose();
    pose.pan[1] = f32::NAN;
    assert!(camera.apply_pose(&pose).is_err());
    pose = camera.pose();
    pose.pitch = std::f32::consts::PI;
    assert!(camera.apply_pose(&pose).is_err());
    pose = camera.pose();
    pose.target.x = f32::INFINITY;
    assert!(camera.apply_pose(&pose).is_err());
    assert_eq!(camera.matrix(), before);
}

#[test]
fn startup_focus_and_reset_share_the_frontal_orientation() {
    let bounds = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    for (width, height) in [(1440, 900), (390, 600)] {
        let mut camera = Camera::new(bounds);
        camera.resize(width, height);
        let startup = camera.matrix();
        assert_eq!(camera.light_basis().z_axis, Vec3::Z);
        assert_eq!(camera.light_basis().y_axis, Vec3::Y);
        camera.rotate(0.6, -0.3).unwrap();
        camera.pan(0.1, -0.2).unwrap();
        camera.zoom(0.7).unwrap();
        camera.reset();
        assert_eq!(camera.matrix(), startup);
        camera.rotate(-0.4, 0.2).unwrap();
        camera.focus(bounds, [0.2, 0.1, 0.6, 0.7]).unwrap();
        assert_eq!(camera.light_basis().z_axis, Vec3::Z);
        assert_eq!(camera.light_basis().y_axis, Vec3::Y);
        let layout = Camera::layout(bounds, camera.aspect(), [0.2, 0.1, 0.6, 0.7]).unwrap();
        assert_eq!(camera.light_basis(), layout.light_basis());
    }
}

#[test]
fn axis_views_preserve_zoom_and_pivot_projection_including_both_poles() {
    use std::f32::consts::{FRAC_PI_2, PI};
    let mut original = Camera::new(Bounds {
        min: Vec3::splat(-2.0),
        max: Vec3::splat(2.0),
    });
    let mut pose = original.pose();
    pose.target = Vec3::new(0.3, 0.1, 0.2);
    original.apply_pose(&pose).unwrap();
    original.pan(0.1, -0.2).unwrap();
    original.zoom(0.7).unwrap();
    let pivot = Vec3::new(0.1, -0.1, 0.1);
    let before = original.matrix().project_point3(pivot);
    for (yaw, pitch, direction) in [
        (FRAC_PI_2, 0.0, Vec3::X),
        (3.0 * FRAC_PI_2, 0.0, -Vec3::X),
        (0.0, FRAC_PI_2, Vec3::Y),
        (0.0, -FRAC_PI_2, -Vec3::Y),
        (0.0, 0.0, Vec3::Z),
        (PI, 0.0, -Vec3::Z),
    ] {
        let mut camera = original.clone();
        camera.orient_around(pivot, yaw, pitch).unwrap();
        let basis = camera.light_basis();
        assert!((basis.z_axis - direction).length() < 1e-6);
        assert_eq!(camera.distance(), original.distance());
        assert!(camera.matrix().is_finite());
        let center = camera.matrix().project_point3(pivot);
        assert!((center - before).length() < 1e-5);
        let right = camera.matrix().project_point3(pivot + basis.x_axis * 0.01);
        let up = camera.matrix().project_point3(pivot + basis.y_axis * 0.01);
        assert!(right.x > center.x && (right.y - center.y).abs() < 1e-5);
        assert!(up.y > center.y && (up.x - center.x).abs() < 1e-5);
        camera.rotate_around(pivot, 0.1, -0.1).unwrap();
        assert!(camera.matrix().is_finite());
    }
    for (pivot, yaw, pitch) in [
        (Vec3::NAN, 0.0, 0.0),
        (pivot, f32::INFINITY, 0.0),
        (pivot, 0.0, f32::NAN),
        (pivot, 0.0, PI),
    ] {
        let mut camera = original.clone();
        assert!(camera.orient_around(pivot, yaw, pitch).is_err());
        assert_eq!(camera.matrix(), original.matrix());
    }
}

#[test]
fn explosion_tracking_contains_then_centers_the_moving_selection() {
    let body = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    for (width, height, frame) in [
        (1440, 900, [0.3, 0.12, 0.4, 0.68]),
        (390, 600, [0.03, 0.18, 0.94, 0.58]),
    ] {
        let mut original = Camera::new(body);
        original.resize(width, height);
        original.rotate(0.7, -0.3).unwrap();
        original.pan(0.6, -0.7).unwrap();
        original.zoom(0.1).unwrap();
        for offset in [Vec3::new(0.4, 0.8, 0.0), Vec3::new(-3.0, -4.0, 6.0)] {
            let bounds = Bounds {
                min: offset - Vec3::splat(0.1),
                max: offset + Vec3::splat(0.1),
            };
            for centered in [false, true] {
                let mut camera = original.clone();
                camera.contain(bounds, frame, centered).unwrap();
                assert_eq!(camera.light_basis(), original.light_basis());
                for x in [bounds.min.x, bounds.max.x] {
                    for y in [bounds.min.y, bounds.max.y] {
                        for z in [bounds.min.z, bounds.max.z] {
                            let point = camera.matrix().project_point3(Vec3::new(x, y, z));
                            let (u, v) = ((point.x + 1.0) / 2.0, (1.0 - point.y) / 2.0);
                            assert!(u >= frame[0] - 1e-4 && u <= frame[0] + frame[2] + 1e-4);
                            assert!(v >= frame[1] - 1e-4 && v <= frame[1] + frame[3] + 1e-4);
                            assert!(point.z.abs() <= 1.0);
                        }
                    }
                }
                let center = camera.matrix().project_point3(bounds.center());
                if centered {
                    assert!((center.x - (2.0 * frame[0] + frame[2] - 1.0)).abs() < 1e-4);
                    assert!((center.y - (1.0 - 2.0 * frame[1] - frame[3])).abs() < 1e-4);
                }
            }
        }
        let mut camera = original.clone();
        assert!(camera.contain(body, [0.0, 0.0, 0.0, 1.0], true).is_err());
        assert_eq!(camera.matrix(), original.matrix());
    }
    let mut camera = Camera::new(body);
    let part = Bounds {
        min: Vec3::new(0.1, 0.2, -0.1),
        max: Vec3::new(0.3, 0.4, 0.1),
    };
    let before = camera.matrix().project_point3(part.center());
    camera.contain(part, [0.1, 0.1, 0.8, 0.8], false).unwrap();
    let after = camera.matrix().project_point3(part.center());
    assert!(
        (before.truncate() - after.truncate()).length() < 1e-5,
        "Keep an already visible selection off center until the centering stage"
    );
}

#[test]
fn finishing_a_camera_transition_copies_the_exact_goal() {
    let bounds = Bounds {
        min: Vec3::ZERO,
        max: Vec3::ONE,
    };
    let mut camera = Camera::new(bounds);
    let goal = Camera::layout(
        bounds.translated(Vec3::new(0.37, 20.1, -0.42)),
        1.5,
        [0.2, 0.1, 0.6, 0.7],
    )
    .unwrap();
    assert!(!camera.approach(&goal, 1.0));
    assert_eq!(camera.matrix(), goal.matrix());
}

#[test]
fn screen_zoom_keeps_the_pointer_ray_fixed_after_pan_rotation_and_focus() {
    let body = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    let part = Bounds {
        min: Vec3::new(0.3, 0.5, -0.1),
        max: Vec3::new(0.5, 0.7, 0.1),
    };
    for aspect in [0.65, 1.6] {
        for focused in [false, true] {
            for (x, y) in [(0.0, 0.0), (-0.7, 0.6), (0.8, -0.5)] {
                let mut camera = Camera::new(body);
                camera.resize((1000.0 * aspect) as u32, 1000);
                if focused {
                    camera.focus(part, [0.2, 0.1, 0.6, 0.7]).unwrap();
                }
                camera.rotate(0.4, -0.2).unwrap();
                camera.pan(0.15, -0.12).unwrap();
                let before = camera.matrix();
                let depth = before.project_point3(camera.target()).z;
                let anchor = glam::DMat4::from_cols_array(&before.to_cols_array().map(f64::from))
                    .inverse()
                    .project_point3(glam::DVec3::new(x as f64, y as f64, depth as f64))
                    .as_vec3();
                // Every depth on the pointer ray must stay under the cursor.
                let nearer = camera.eye().lerp(anchor, 0.7);
                let basis = camera.light_basis();
                let distance = camera.distance();
                for factor in [0.6, 1.0 / 0.6] {
                    camera.zoom_at(x, y, factor).unwrap();
                    for point in [anchor, nearer] {
                        let screen = camera.matrix().project_point3(point);
                        assert!(
                            (screen.x - x).abs() < 2e-4 && (screen.y - y).abs() < 2e-4,
                            "aspect={aspect}, focused={focused}, pointer=({x}, {y}), factor={factor}, before={:?}, after={screen:?}",
                            before.project_point3(point)
                        );
                    }
                    assert_eq!(camera.light_basis(), basis);
                }
                assert!((camera.distance() - distance).abs() < 1e-5);
                assert!(camera.matrix().abs_diff_eq(before, 1e-4));
                for (x, y, factor) in [
                    (f32::NAN, 0.0, 1.0),
                    (0.0, f32::INFINITY, 1.0),
                    (0.0, 0.0, 0.0),
                ] {
                    let before = camera.matrix();
                    assert!(camera.zoom_at(x, y, factor).is_err());
                    assert_eq!(camera.matrix(), before);
                }
            }
        }
    }
}

#[test]
fn screen_zoom_limits_stay_inside_the_enclosure_even_when_panned_away() {
    let bounds = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    for pan in [0.3, 3.0, -3.0] {
        let mut camera = Camera::new(bounds);
        camera.pan(pan, -pan).unwrap();
        for factor in [0.001, 1000.0, 0.5, 2.0, 0.001] {
            camera.zoom_at(-0.7, 0.6, factor).unwrap();
            assert!(camera.eye().is_finite() && camera.matrix().is_finite());
            assert!(camera.eye().distance(bounds.center()) <= camera.enclosure_radius() * 0.90001);
        }
    }
}

#[test]
fn viewport_centering_preserves_zoom_orientation_and_depth() {
    let bounds = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    let mut camera = Camera::new(bounds);
    camera.rotate(0.3, -0.1).unwrap();
    camera.pan(0.1, -0.2).unwrap();
    camera.zoom(0.6).unwrap();
    let eye = camera.eye();
    let distance = camera.distance();
    let basis = camera.light_basis();
    for pivot in [Vec3::new(0.6, 0.5, 0.1), bounds.center()] {
        let depth = camera.matrix().project_point3(pivot).z;
        for (x, y) in [(-0.4, 0.12), (0.0, 0.04), (-0.4, 0.12)] {
            camera.center_on(pivot, x, y).unwrap();
            assert!(
                camera
                    .matrix()
                    .project_point3(pivot)
                    .abs_diff_eq(Vec3::new(x, y, depth), 1e-5)
            );
            assert!(camera.eye().abs_diff_eq(eye, 1e-5));
            assert_eq!(camera.distance(), distance);
            assert!(camera.light_basis().abs_diff_eq(basis, 1e-5));
            camera.rotate_around(pivot, 0.0, 0.0).unwrap();
        }
    }
    let before = camera.matrix();
    assert!(camera.center_on(Vec3::NAN, 0.0, 0.0).is_err());
    assert!(camera.center_on(Vec3::ZERO, f32::NAN, 0.0).is_err());
    assert_eq!(camera.matrix(), before);
}

#[test]
fn switching_orbit_pivots_preserves_the_view_and_rotates_around_each_selection() {
    let bounds = Bounds {
        min: Vec3::new(-0.4, 0.0, -0.3),
        max: Vec3::new(0.4, 1.8, 0.3),
    };
    let mut camera = Camera::new(bounds);
    camera.pan(0.15, -0.12).unwrap();
    camera.zoom(0.5).unwrap();
    for pivot in [
        Vec3::new(0.2, 1.6, 0.1),
        Vec3::new(-0.2, 0.3, -0.1),
        bounds.center(),
    ] {
        let before = camera.matrix();
        let distance = camera.distance();
        camera.rotate_around(pivot, 0.0, 0.0).unwrap();
        assert!(camera.matrix().abs_diff_eq(before, 1e-5));
        assert_eq!(camera.distance(), distance, "Selection must preserve zoom");
        let screen = before.project_point3(pivot).truncate();
        for (yaw, pitch) in [(0.5, 0.2), (-1.1, -0.4), (2.3, 0.5)] {
            let eye_distance = camera.eye().distance(pivot);
            camera.rotate_around(pivot, yaw, pitch).unwrap();
            assert!((camera.eye().distance(pivot) - eye_distance).abs() < 1e-4);
            assert!((camera.matrix().project_point3(pivot).truncate() - screen).length() < 1e-4);
        }
        for factor in [0.7, 1.2, 0.9] {
            camera.zoom_around(pivot, factor).unwrap();
            assert!((camera.matrix().project_point3(pivot).truncate() - screen).length() < 1e-4);
        }
    }
    camera.zoom(100.0).unwrap();
    let pivot = Vec3::new(0.3, 1.7, 0.1);
    let screen = camera.matrix().project_point3(pivot).truncate();
    for _ in 0..20 {
        camera.rotate_around(pivot, 0.3, 0.05).unwrap();
        assert!(camera.eye().distance(bounds.center()) <= camera.enclosure_radius() * 0.90001);
        assert!((camera.matrix().project_point3(pivot).truncate() - screen).length() < 1e-4);
    }
    let before = camera.matrix();
    assert!(camera.rotate_around(Vec3::NAN, 0.1, 0.0).is_err());
    assert!(camera.rotate_around(pivot, f32::NAN, 0.0).is_err());
    assert_eq!(camera.matrix(), before);
}

#[test]
fn panning_keeps_the_model_pivot_and_rotation_keeps_its_screen_position() {
    let body = Bounds {
        min: Vec3::new(-0.4, 0.0, -0.3),
        max: Vec3::new(0.4, 1.8, 0.3),
    };
    let part = Bounds {
        min: Vec3::new(0.1, 1.5, 0.0),
        max: Vec3::new(0.2, 1.6, 0.1),
    };
    let mut focused = Camera::new(body);
    focused.focus(part, [0.25, 0.1, 0.5, 0.7]).unwrap();
    for mut camera in [
        Camera::new(body),
        focused,
        Camera::layout(body, 1.6, [0.25, 0.1, 0.5, 0.7]).unwrap(),
    ] {
        let pivot = camera.target();
        let before = camera.matrix().project_point3(pivot);
        camera.pan(0.13, -0.17).unwrap();
        assert_eq!(
            camera.target(),
            pivot,
            "Pan must not move the orbit pivot away from the model"
        );
        let panned = camera.matrix().project_point3(pivot);
        assert!(
            panned.distance(before) > 0.1,
            "Pan must still reposition the model on screen"
        );
        for (yaw, pitch) in [(0.5, 0.2), (-1.1, -0.4), (2.3, 0.5)] {
            camera.rotate(yaw, pitch).unwrap();
            camera.zoom(0.8).unwrap();
            assert_eq!(camera.target(), pivot);
            assert!(
                (camera.matrix().project_point3(pivot).truncate() - panned.truncate()).length()
                    < 1e-4,
                "Rotation must keep the off-center model pivot fixed on screen"
            );
        }
        camera.zoom(100.0).unwrap();
        camera.rotate(0.7, 0.5).unwrap();
        assert_eq!(
            camera.target(),
            pivot,
            "Zoom limits must not move a focused model's pivot"
        );
        let (shadow_center, _) = camera.shadow_volume();
        assert!(
            shadow_center.distance(pivot) > 0.01,
            "Shadow detail must follow the panned view"
        );
        camera.reset();
        assert!(
            (camera.matrix().project_point3(pivot).truncate() - before.truncate()).length() < 1e-4
        );
    }
}

#[test]
fn child_focus_uses_the_startup_canvas_center() {
    let body = Bounds {
        min: Vec3::new(-0.4, 0.0, -0.3),
        max: Vec3::new(0.4, 1.8, 0.3),
    };
    let part = Bounds {
        min: Vec3::new(0.1, 1.5, 0.0),
        max: Vec3::new(0.2, 1.6, 0.1),
    };
    let mut camera = Camera::new(body);
    for (width, height, frame) in [
        (1440, 900, [0.24, 0.13, 0.45, 0.76]),
        (390, 600, [0.03, 0.2, 0.94, 0.65]),
    ] {
        camera.resize(width, height);
        camera.focus(part, frame).unwrap();
        let projected = camera.matrix().project_point3(part.center());
        assert!(projected.x.abs() < 1e-5);
        assert!(
            (projected.y - 0.04).abs() < 1e-5,
            "Child focus must use the startup canvas center"
        );
        let distance = camera.distance();
        camera.reframe(frame).unwrap();
        assert_eq!(camera.distance(), distance);
        let projected = camera.matrix().project_point3(part.center());
        assert!(projected.x.abs() < 1e-5 && (projected.y - 0.04).abs() < 1e-5);
    }
}

#[test]
fn reframing_preserves_manual_camera_pose() {
    let bounds = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    let mut camera = Camera::new(bounds);
    camera.focus(bounds, [0.24, 0.13, 0.45, 0.76]).unwrap();
    camera.rotate(0.4, -0.2).unwrap();
    camera.pan(0.08, -0.04).unwrap();
    camera.zoom(0.7).unwrap();
    let before = camera.matrix();
    for frame in [[0.03, 0.2, 0.94, 0.65], [0.24, 0.13, 0.45, 0.76]] {
        camera.reframe(frame).unwrap();
        assert_eq!(camera.matrix(), before);
    }
    assert!(camera.reframe([0.0, 0.0, 0.0, 1.0]).is_err());
    assert_eq!(camera.matrix(), before);
}

#[test]
fn enlarging_and_shrinking_the_viewport_keeps_the_view_inside_its_frame() {
    let bounds = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    let small = (1280, 800, [0.2, 0.1, 0.5, 0.62]);
    let large = (1920, 1200, [0.3, 0.2, 0.4, 0.496]);
    let mut camera = Camera::new(bounds);
    camera.set_viewport(small.0, small.1, small.2).unwrap();
    camera.rotate(0.4, -0.2).unwrap();
    camera.zoom(0.7).unwrap();
    camera.pan(0.08, -0.04).unwrap();
    let position = |camera: &Camera, [left, top, width, height]: [f32; 4]| {
        let [x, y] = camera.screen_projection()(camera.target()).unwrap();
        Vec3::new((x - left) / width, (y - top) / height, 0.0)
    };
    let before = position(&camera, small.2);
    let matrix = camera.matrix();
    for (width, height, frame) in [large, small, large, small] {
        camera.set_viewport(width, height, frame).unwrap();
        assert!(position(&camera, frame).abs_diff_eq(before, 1e-5));
    }
    assert!(camera.matrix().abs_diff_eq(matrix, 1e-5));
    let matrix = camera.matrix();
    assert!(camera.set_viewport(1920, 1200, [0.0; 4]).is_err());
    assert_eq!(camera.matrix(), matrix);
}

#[test]
fn a_panned_model_keeps_its_offset_when_the_window_changes_shape() {
    let bounds = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    let offset = |camera: &Camera, width: u32, height: u32, center: [f32; 2]| {
        let project = camera.screen_projection();
        let [x, y] = project(camera.target()).unwrap();
        let [edge, _] = project(camera.target() + camera.light_basis().x_axis * 0.5).unwrap();
        let model = (edge - x) * width as f32;
        Vec3::new(
            (x - center[0]) * width as f32 / model,
            (y - center[1]) * height as f32 / model,
            0.0,
        )
    };
    let mut anatomy = Camera::new(bounds);
    anatomy.resize_preserving_pose(1280, 800);
    anatomy.pan(0.12, -0.1).unwrap();
    let before = offset(&anatomy, 1280, 800, [0.5; 2]);
    for (width, height) in [(1919, 1049), (900, 1200), (1280, 800)] {
        anatomy.resize_preserving_pose(width, height);
        assert!(offset(&anatomy, width, height, [0.5; 2]).abs_diff_eq(before, 1e-4));
    }

    let small = (1280, 800, [0.24, 0.1, 0.3, 0.68]);
    let mut radiology = Camera::new(bounds);
    let follow = |camera: &mut Camera, (width, height, frame): (u32, u32, [f32; 4])| {
        camera
            .set_viewport_following_model(width, height, frame)
            .unwrap();
        let center = [frame[0] + frame[2] * 0.5, frame[1] + frame[3] * 0.5];
        offset(camera, width, height, center)
    };
    follow(&mut radiology, small);
    radiology.pan(0.06, -0.08).unwrap();
    let before = follow(&mut radiology, small);
    for viewport in [
        (1919, 1049, [0.24, 0.1, 0.31, 0.68]),
        (1280, 600, [0.1, 0.1, 0.8, 0.5]),
        small,
    ] {
        assert!(follow(&mut radiology, viewport).abs_diff_eq(before, 1e-4));
    }
}

#[test]
fn full_viewport_focus_restores_startup_position_and_scale() {
    let body = Bounds {
        min: Vec3::new(-0.4, 0.0, -0.3),
        max: Vec3::new(0.4, 1.8, 0.3),
    };
    let part = Bounds {
        min: Vec3::new(0.1, 1.5, 0.0),
        max: Vec3::new(0.2, 1.6, 0.1),
    };
    let mut camera = Camera::new(body);
    for (width, height) in [(1440, 900), (390, 600)] {
        let mut startup = Camera::new(body);
        startup.resize(width, height);
        camera.resize(width, height);
        camera.focus(part, [0.24, 0.13, 0.45, 0.76]).unwrap();
        camera.pan(0.1, -0.1).unwrap();
        camera.rotate(0.5, -0.3).unwrap();
        camera.zoom(0.5).unwrap();
        camera.focus(body, [0.0, 0.0, 1.0, 1.0]).unwrap();
        for (actual, expected) in camera
            .matrix()
            .to_cols_array()
            .into_iter()
            .zip(startup.matrix().to_cols_array())
        {
            assert!(
                (actual - expected).abs() < 1e-5,
                "General framing must restore the exact startup camera"
            );
        }
        camera.reframe([0.24, 0.13, 0.45, 0.76]).unwrap();
        assert_eq!(camera.matrix(), startup.matrix());
    }
}

#[test]
fn system_focus_keeps_at_least_the_startup_scale_after_resize() {
    let body = Bounds {
        min: Vec3::new(-0.4, 0.0, -0.3),
        max: Vec3::new(0.4, 1.8, 0.3),
    };
    for bounds in [
        body,
        Bounds {
            min: body.min + Vec3::splat(0.01),
            max: body.max - Vec3::splat(0.01),
        },
    ] {
        let mut camera = Camera::new(body);
        for (width, height, frame) in [
            (1440, 900, [0.24, 0.13, 0.45, 0.76]),
            (390, 600, [0.03, 0.2, 0.94, 0.65]),
        ] {
            let mut startup = Camera::new(body);
            startup.resize(width, height);
            camera.resize(width, height);
            camera.zoom(0.5).unwrap();
            camera.focus(bounds, frame).unwrap();
            assert!(
                (camera.distance() - startup.distance()).abs() < 1e-5,
                "System focus must match the initial full-body scale"
            );
            assert_eq!(camera.target(), bounds.center());
            camera.reset();
            camera.reframe(frame).unwrap();
            assert!((camera.distance() - startup.distance()).abs() < 1e-5);
        }
    }
}

#[test]
fn focus_frames_small_geometry_between_panels_and_after_resize() {
    let body = Bounds {
        min: Vec3::new(-0.4, 0.0, -0.3),
        max: Vec3::new(0.4, 1.8, 0.3),
    };
    let check_frame = |camera: &Camera, bounds: Bounds, frame: [f32; 4]| {
        let [_, _, width, height] = frame;
        let left = (1.0 - width) * 0.5;
        let top = 0.48 - height * 0.5;
        for x in [bounds.min.x, bounds.max.x] {
            for y in [bounds.min.y, bounds.max.y] {
                for z in [bounds.min.z, bounds.max.z] {
                    let point = camera.matrix().project_point3(Vec3::new(x, y, z));
                    let u = (point.x + 1.0) / 2.0;
                    let v = (1.0 - point.y) / 2.0;
                    assert!(u >= left - 1e-4 && u <= left + width + 1e-4);
                    assert!(v >= top - 1e-4 && v <= top + height + 1e-4);
                    assert!(point.z.abs() <= 1.0);
                }
            }
        }
    };
    for radius in [0.01, 0.0001] {
        let bounds = Bounds {
            min: Vec3::new(0.1, 1.7, 0.0) - Vec3::splat(radius),
            max: Vec3::new(0.1, 1.7, 0.0) + Vec3::splat(radius),
        };
        let mut camera = Camera::new(body);
        camera.resize(1440, 900);
        let initial_distance = camera.distance();
        let desktop = [0.24, 0.13, 0.45, 0.76];
        camera.focus(bounds, desktop).unwrap();
        assert_eq!(camera.target(), bounds.center());
        assert!(camera.distance() < initial_distance);
        check_frame(&camera, bounds, desktop);
        camera.resize(390, 600);
        let mobile = [0.03, 0.2, 0.94, 0.65];
        camera.reframe(mobile).unwrap();
        check_frame(&camera, bounds, mobile);
        let previous_target = camera.target();
        let previous_distance = camera.distance();
        for invalid in [
            [0.0, 0.0, 0.0, 1.0],
            [-0.1, 0.0, 1.0, 1.0],
            [0.1, 0.0, 1.0, 1.0],
            [0.0, 0.0, f32::NAN, 1.0],
        ] {
            assert!(camera.focus(body, invalid).is_err());
            assert_eq!(camera.target(), previous_target);
            assert_eq!(camera.distance(), previous_distance);
        }
    }
}

#[test]
fn shadow_projection_covers_anatomy_and_orders_occluders() {
    for bounds in [
        Bounds {
            min: Vec3::new(-0.4, -0.9, -0.2),
            max: Vec3::new(0.4, 0.9, 0.2),
        },
        Bounds {
            min: Vec3::ZERO,
            max: Vec3::ZERO,
        },
    ] {
        for (yaw, pitch) in [(0.0, 0.0), (std::f32::consts::PI, 1.55), (2.0, -1.55)] {
            let mut camera = Camera::new(bounds);
            camera.orient_around(camera.target(), yaw, pitch).unwrap();
            let light = camera.light_basis() * Vec3::new(std::f32::consts::FRAC_1_SQRT_2, 0.5, 0.5);
            let matrix = Bounds::shadow_matrix_at(bounds.center(), bounds.radius(), light);
            assert!(matrix.is_finite());
            for x in [bounds.min.x, bounds.max.x] {
                for y in [bounds.min.y, bounds.max.y] {
                    for z in [bounds.min.z, bounds.max.z] {
                        assert!(
                            matrix
                                .project_point3(Vec3::new(x, y, z))
                                .abs()
                                .max_element()
                                <= 1.0
                        );
                    }
                }
            }
            let front = matrix.project_point3(bounds.center() + light * 0.0001);
            let back = matrix.project_point3(bounds.center());
            assert!(front.z < back.z);
        }
    }
}

#[test]
fn lights_follow_camera_orbit_and_ignore_pan_and_zoom() {
    let mut camera = Camera::new(Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    });
    for (yaw, pitch) in [(0.0, 0.0), (std::f32::consts::PI, 1.4), (2.0, -2.8)] {
        camera.rotate(yaw, pitch).unwrap();
        let basis = camera.light_basis();
        assert!((basis.z_axis - (camera.eye() - camera.target()).normalize()).length() < 1e-5);
        assert!((basis.determinant() - 1.0).abs() < 1e-5);
        camera.pan(0.1, -0.1).unwrap();
        camera.zoom(0.8).unwrap();
        assert_eq!(camera.light_basis(), basis);
    }
}

#[test]
fn camera_stays_ten_percent_inside_the_fixed_enclosure() {
    let bounds = Bounds {
        min: Vec3::new(-0.4, 0.0, -0.3),
        max: Vec3::new(0.4, 1.8, 0.3),
    };
    let mut camera = Camera::new(bounds);
    let limit = camera.enclosure_radius() * 0.9;
    let check = |camera: &Camera| {
        assert!(camera.eye().is_finite());
        assert!(camera.matrix().is_finite());
        assert!(camera.eye().distance(bounds.center()) <= limit + limit * 1e-5);
    };
    camera.zoom(f32::MAX).unwrap();
    assert!((camera.eye().distance(bounds.center()) - limit).abs() < 1e-5);
    check(&camera);
    for (x, y) in [(100.0, -100.0), (-100.0, 100.0), (1e10, -1e10)] {
        camera.pan(x, y).unwrap();
        check(&camera);
        for pitch in [-3.0, 0.7, 3.0] {
            camera.rotate(1.2, pitch).unwrap();
            check(&camera);
            camera.zoom(100.0).unwrap();
            check(&camera);
            camera.zoom(0.001).unwrap();
            check(&camera);
        }
    }
    camera.zoom(f32::MAX).unwrap();
    let previous = camera.eye();
    assert!(camera.pan(f32::MAX, f32::MAX).is_err());
    assert_eq!(camera.eye(), previous);
    camera.resize(200, 1600);
    check(&camera);
    camera.reset();
    check(&camera);
    assert!(camera.target().distance(bounds.center()) < 1e-5);
}

#[test]
fn camera_fits_narrow_viewports_and_rejects_invalid_inputs() {
    let bounds = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    let mut camera = Camera::new(bounds);
    let initial_yaw = camera.pose().yaw;
    let initial_pitch = camera.pose().pitch;
    let wide_distance = camera.distance();
    camera.resize(390, 480);
    assert!(camera.distance() > wide_distance);
    camera.rotate(0.5, 100.0).unwrap();
    assert!(camera.matrix().is_finite());
    assert!(camera.zoom(0.0).is_err());
    assert!(camera.rotate(f32::NAN, 0.0).is_err());
    assert!(camera.pan(f32::INFINITY, 0.0).is_err());
    camera.reset();
    assert_eq!(camera.pose().yaw, initial_yaw);
    assert_eq!(camera.pose().pitch, initial_pitch);
    assert_eq!(camera.eye().x, camera.target().x);
    assert_eq!(camera.eye().y, camera.target().y);
    assert!(camera.eye().z > camera.target().z);
    let check_frame = |camera: &Camera| {
        let center = camera.matrix().project_point3(camera.target());
        assert!(center.x.abs() < 1e-5);
        assert!((center.y - 0.04).abs() < 1e-5);
    };
    check_frame(&camera);
    camera.rotate(0.6, -0.3).unwrap();
    camera.zoom(0.8).unwrap();
    camera.pan(0.1, -0.2).unwrap();
    let panned = camera.matrix().project_point3(bounds.center());
    assert!((panned.x + 0.2 / camera.aspect()).abs() < 1e-5);
    assert!((panned.y - 0.44).abs() < 1e-5);
    camera.reset();
    check_frame(&camera);
}

#[test]
fn shadow_volume_tightens_while_zooming() {
    let bounds = Bounds {
        min: Vec3::splat(-1.0),
        max: Vec3::splat(1.0),
    };
    let mut camera = Camera::new(bounds);
    let (_, wide) = camera.shadow_volume();
    assert!((wide - bounds.radius() * 1.01).abs() < 1e-4);
    camera.zoom(0.1).unwrap();
    let (center, tight) = camera.shadow_volume();
    assert!(tight < wide * 0.5, "zoom must shrink the shadow frustum");
    assert!((center - camera.target()).length() < 1e-6);
    // Fitted frustum must still project its own center inside clip space.
    let light = camera.light_basis() * Vec3::new(std::f32::consts::FRAC_1_SQRT_2, 0.5, 0.5);
    let matrix = Bounds::shadow_matrix_at(center, tight, light);
    assert!(matrix.is_finite());
    assert!(matrix.project_point3(center).abs().max_element() <= 1.0);
}

#[test]
fn a_structure_on_the_far_side_turns_the_camera_to_the_side_that_shows_it() {
    let bounds = |z: f32, half: f32| Bounds {
        min: Vec3::new(-half, -half, z - half),
        max: Vec3::new(half, half, z + half),
    };
    let body = bounds(0.0, 1.0);
    let (back, front, middle) = (bounds(-0.6, 0.1), bounds(0.6, 0.1), bounds(-0.05, 0.1));
    let mut camera = Camera::new(body);
    assert!(!camera.turn_to_face(front, body).unwrap());
    assert!(!camera.turn_to_face(middle, body).unwrap());
    assert!(camera.turn_to_face(back, body).unwrap());
    assert!(camera.eye().z < body.min.z);
    assert!(!camera.turn_to_face(back, body).unwrap());
    assert!(camera.turn_to_face(front, body).unwrap());
    assert!(camera.eye().z > body.max.z);
}
