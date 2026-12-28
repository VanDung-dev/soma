use renderer::Scene;
use serde_json::json;

const IDENTITY: [[f32; 4]; 4] = [
    [1.0, 0.0, 0.0, 0.0],
    [0.0, 1.0, 0.0, 0.0],
    [0.0, 0.0, 1.0, 0.0],
    [0.0, 0.0, 0.0, 1.0],
];

fn triangle(index_width: usize) -> Vec<u8> {
    let mut mirrored = IDENTITY;
    mirrored[0][0] = -1.0;
    let header = json!({
        "materials": { "7": { "pbrMetallicRoughness": { "baseColorFactor": [0.5, 0.25, 1.0, 1.0] } } },
        "meshes": [{
            "material": 7,
            "index_width": index_width,
            "lengths": [36, 36, 24, 3 * index_width],
            "instances": [
                { "object_id": "left", "transform": IDENTITY },
                { "object_id": "right", "transform": mirrored },
            ],
        }],
    })
    .to_string();
    let mut bytes = (header.len() as u32).to_le_bytes().to_vec();
    bytes.extend(header.as_bytes());
    let positions = [1.0_f32, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 10.0];
    let normals = [0.0_f32, 0.0, 1.0].repeat(3);
    bytes.extend(
        positions
            .iter()
            .chain(&normals)
            .flat_map(|v| v.to_le_bytes()),
    );
    bytes.extend((1..=12_u16).flat_map(|v| (v * 300).to_le_bytes()));
    for index in [0_u32, 1, 2] {
        bytes.extend(&index.to_le_bytes()[..index_width]);
    }
    bytes
}

#[test]
fn plastic_system_decodes_vertices_colors_and_indices() {
    for index_width in [2, 4] {
        let (scene, colors) = Scene::from_plastic_system(&triangle(index_width)).unwrap();
        let [left, right] = scene.parts.as_slice() else {
            panic!("Expected two parts");
        };
        assert_eq!(
            (left.source_id.as_str(), right.source_id.as_str()),
            ("left", "right")
        );
        assert_eq!(
            left.vertices,
            [
                1.0, 2.0, 3.0, 0.0, 0.0, 1.0, 4.0, 5.0, 6.0, 0.0, 0.0, 1.0, 7.0, 8.0, 10.0, 0.0,
                0.0, 1.0
            ]
        );
        assert_eq!(right.vertices[..3], [-1.0, 2.0, 3.0]);
        assert_eq!(left.indices, [0, 1, 2]);
        assert_eq!(right.indices, [0, 2, 1]);
        let expected: Vec<u16> = (1..=12).map(|v| v * 300).collect();
        assert_eq!(colors, expected.repeat(2));
        assert_eq!(left.color, [0.5, 0.25, 1.0, 1.0]);
        let average = [1500.0, 1800.0, 2100.0].map(|value| value / f32::from(u16::MAX));
        for (cut, (color, average)) in left.cut_color.iter().zip(left.color.iter().zip(average)) {
            assert!((cut - color * average).abs() < 1e-6);
        }
        assert!(left.blend);
    }
}

#[test]
fn plastic_system_rejects_truncated_and_extra_geometry() {
    let mut bytes = triangle(2);
    bytes.push(0);
    assert!(Scene::from_plastic_system(&bytes).is_err());
    bytes.truncate(bytes.len() - 2);
    assert!(Scene::from_plastic_system(&bytes).is_err());
}
