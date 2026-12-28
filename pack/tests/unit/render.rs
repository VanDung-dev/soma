use super::*;

fn geometry() -> Geometry {
    let identity = glam::Mat4::IDENTITY.to_cols_array_2d();
    let mesh = |id| {
        serde_json::json!({
            "material": 0, "index_width": 2, "lengths": [36, 36, 24, 6],
            "instances": [{ "object_id": id, "transform": identity }],
        })
    };
    let header = serde_json::json!({
        "materials": { "0": { "pbrMetallicRoughness": {} } },
        "meshes": [mesh("hidden"), mesh("shown")],
    })
    .to_string();
    let mut bytes = (header.len() as u32).to_le_bytes().to_vec();
    bytes.extend(header.as_bytes());
    for color in [[0, u16::MAX, 0, u16::MAX], [u16::MAX, 0, 0, u16::MAX]] {
        let positions = [0_f32, 0., 0., 1., 0., 0., 0., 1., 0.];
        let normals = [0_f32, 0., 1.].repeat(3);
        bytes.extend(
            positions
                .iter()
                .chain(&normals)
                .flat_map(|v| v.to_le_bytes()),
        );
        bytes.extend(color.repeat(3).iter().flat_map(|v| v.to_le_bytes()));
        bytes.extend([0_u16, 1, 2].iter().flat_map(|v| v.to_le_bytes()));
    }
    let (mut scene, colors) = Scene::from_plastic_system(&bytes).unwrap();
    scene.parts[0].visible = false;
    Geometry { scene, colors }
}

#[test]
fn preview_draws_visible_parts_with_their_own_colors() -> Result<()> {
    let image = image(&[geometry()], [0.; 3], 32)?;
    let [r, g, b, a] = image.get_pixel(7, 24).0;
    assert!(r > 200 && g < 100 && b < 100 && a == 255);
    assert_eq!(image.get_pixel(24, 7).0, [0; 4]);
    Ok(())
}

#[test]
fn preview_rejects_missing_and_extra_vertex_colors() {
    let mut short = geometry();
    short.colors.truncate(20);
    assert!(image(&[short], [0.; 3], 32).is_err());
    let mut long = geometry();
    long.colors.extend([0; 4]);
    assert!(image(&[long], [0.; 3], 32).is_err());
}
