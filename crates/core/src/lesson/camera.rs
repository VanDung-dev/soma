use glam::Vec3;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct CameraPose {
    pub target: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub distance: f32,
    pub pan: [f32; 2],
}

impl CameraPose {
    pub fn validate(&self) -> Result<(), String> {
        if !self.target.is_finite()
            || self.target.abs().max_element() > 1e12
            || !self.yaw.is_finite()
            || self.yaw.abs() > std::f32::consts::TAU
            || !self.pitch.is_finite()
            || self.pitch.abs() > std::f32::consts::FRAC_PI_2
            || !self.distance.is_finite()
            || self.distance <= 0.0
            || self.distance > 1e12
            || self.pan.iter().any(|v| !v.is_finite() || v.abs() > 1e6)
        {
            return Err("Invalid camera pose".into());
        }
        Ok(())
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SceneView {
    pub camera: CameraPose,
    pub explosion: f32,
}

impl SceneView {
    pub fn validate(&self) -> Result<(), String> {
        self.camera.validate()?;
        if !self.explosion.is_finite() || !(0.0..=100.0).contains(&self.explosion) {
            return Err("Invalid scene explosion".into());
        }
        Ok(())
    }
}
