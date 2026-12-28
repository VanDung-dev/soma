use anyhow::{Result, ensure};
use glam::{Mat3, Vec3, Vec4, Vec4Swizzles};
use image::{Rgba, RgbaImage};
use renderer::Scene;

pub(super) struct Geometry {
    pub scene: Scene,
    pub colors: Vec<u16>,
}

struct Vertex {
    position: Vec3,
    color: Vec4,
}

#[derive(Default)]
struct Pixel {
    depth: f32,
    opaque: Vec4,
    transparent: Vec4,
    opacity: f32,
}

impl Pixel {
    fn resolve(&self) -> Vec4 {
        if self.transparent.w == 0. {
            return self.opaque;
        }
        let rgb = self.transparent.xyz() / self.transparent.w;
        rgb.extend(1.) * self.opacity + self.opaque * (1. - self.opacity)
    }
}

fn shade(normal: Vec3, color: Vec4) -> Vec4 {
    let n = if normal.z < 0. { -normal } else { normal };
    let light = Vec3::new(-0.48, 0.66, 0.58).normalize();
    let diffuse = n.dot(light).max(0.);
    let fill = 0.31 + 0.16 * n.z + 0.12 * n.y + 0.77 * diffuse;
    let specular = 0.045 * n.dot((light + Vec3::Z).normalize()).max(0.).powi(16);
    let rgb = (color.xyz() * fill + specular)
        .clamp(Vec3::ZERO, Vec3::ONE)
        .powf(1. / 2.2);
    rgb.extend(color.w)
}

fn triangle(pixels: &mut [Pixel], side: usize, vertices: [&Vertex; 3], blend: bool) {
    let [a, b, c] = vertices;
    let ab = b.position - a.position;
    let ac = c.position - a.position;
    let area = ab.x * ac.y - ab.y * ac.x;
    if area.abs() < 1e-8 {
        return;
    }
    let min = a.position.min(b.position).min(c.position).floor();
    let max = a.position.max(b.position).max(c.position).ceil();
    let inv = area.recip();
    for y in min.y as usize..(max.y as usize).min(side) {
        let dy = y as f32 + 0.5 - a.position.y;
        for x in min.x as usize..(max.x as usize).min(side) {
            let dx = x as f32 + 0.5 - a.position.x;
            let u = (dx * ac.y - dy * ac.x) * inv;
            let v = (dy * ab.x - dx * ab.y) * inv;
            if u < 0. || v < 0. || u + v > 1. {
                continue;
            }
            let depth = a.position.z + u * ab.z + v * ac.z;
            let pixel = &mut pixels[y * side + x];
            if depth <= pixel.depth {
                continue;
            }
            let color = a.color * (1. - u - v) + b.color * u + c.color * v;
            if blend {
                let weight = color.w * (0.1 + depth * depth);
                pixel.transparent += color.xyz().extend(1.) * weight;
                pixel.opacity += (1. - pixel.opacity) * color.w;
            } else {
                pixel.depth = depth;
                pixel.opaque = color;
            }
        }
    }
}

pub(super) fn image(model: &[Geometry], view: [f32; 3], size: u32) -> Result<RgbaImage> {
    let [yaw, pitch, roll] = view.map(f32::to_radians);
    let rotation =
        Mat3::from_rotation_z(roll) * Mat3::from_rotation_x(pitch) * Mat3::from_rotation_y(-yaw);
    let mut min = Vec3::splat(f32::INFINITY);
    let mut max = Vec3::splat(f32::NEG_INFINITY);
    let mut meshes = Vec::new();
    for geometry in model {
        let mut colors = geometry.colors.as_chunks::<4>().0.iter();
        for part in &geometry.scene.parts {
            let count = part.vertices.len() / 6;
            let mut part_colors = colors.by_ref().take(count);
            if !part.visible {
                part_colors.count();
                continue;
            }
            let mut vertices = Vec::with_capacity(count);
            for vertex in part.vertices.as_chunks::<6>().0 {
                let position = rotation * Vec3::from_slice(vertex);
                min = min.min(position);
                max = max.max(position);
                let normal = rotation * Vec3::from_slice(&vertex[3..]);
                let rgba = part_colors
                    .next()
                    .ok_or_else(|| anyhow::anyhow!("Missing vertex colors"))?;
                let color = Vec4::from_array(std::array::from_fn(|i| f32::from(rgba[i]) / 65535.))
                    * Vec4::from_array(part.color);
                vertices.push(Vertex {
                    position,
                    color: shade(normal, color),
                });
            }
            meshes.push((part, vertices));
        }
        ensure!(colors.len() == 0, "Unexpected vertex colors");
    }
    let extent = max - min;
    let width = extent.x.max(extent.y);
    ensure!(width.is_finite() && width > 0., "Invalid preview bounds");
    let side = size as usize * 2;
    let scale = side as f32 * 0.9 / width;
    let center = (max + min) * 0.5;
    for (_, vertices) in &mut meshes {
        for vertex in vertices {
            let p = vertex.position - center;
            vertex.position = Vec3::new(
                p.x * scale + side as f32 * 0.5,
                -p.y * scale + side as f32 * 0.5,
                0.5 + p.z / extent.z.max(1e-6) * 0.98,
            );
        }
    }
    let mut pixels = Vec::with_capacity(side * side);
    pixels.resize_with(side * side, Pixel::default);
    for blend in [false, true] {
        for (part, vertices) in &meshes {
            if part.blend != blend {
                continue;
            }
            for indices in part.indices.as_chunks::<3>().0 {
                triangle(
                    &mut pixels,
                    side,
                    std::array::from_fn(|i| &vertices[indices[i] as usize]),
                    blend,
                );
            }
        }
    }
    Ok(RgbaImage::from_fn(size, size, |x, y| {
        let i = 2 * (y as usize * side + x as usize);
        let sum = pixels[i].resolve()
            + pixels[i + 1].resolve()
            + pixels[i + side].resolve()
            + pixels[i + side + 1].resolve();
        if sum.w == 0. {
            return Rgba([0; 4]);
        }
        let color = (sum.xyz() / sum.w).extend(sum.w / 4.);
        Rgba((color * 255.).round().to_array().map(|v| v as u8))
    }))
}

#[cfg(test)]
#[path = "../../tests/unit/render.rs"]
mod tests;
