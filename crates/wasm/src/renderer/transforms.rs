use ::renderer::Bounds;
use wasm_bindgen::prelude::*;

use super::{AnatomyViewer, util::js_error};

impl AnatomyViewer {
    pub(crate) fn display_bounds(&self, ids: &[String]) -> Result<Option<Bounds>, JsValue> {
        self.scene
            .display_bounds(ids, self.axial_bounds(), |index| {
                self.part_offset(index).into()
            })
            .map_err(js_error)
    }

    pub(crate) fn part_offset(&self, index: usize) -> [f32; 3] {
        (self.explosion.offset(index) + self.separation.offset(&self.scene.parts[index].source_id))
            .to_array()
    }

    pub(super) fn orbit_bounds(&self) -> Result<::renderer::Bounds, JsValue> {
        let ids: std::collections::HashSet<_> = self
            .scene
            .parts
            .iter()
            .filter(|p| {
                p.active
                    && p.visible
                    && (self.scene.selected.is_empty() || p.source_id == self.scene.selected)
            })
            .map(|p| p.source_id.clone())
            .collect();
        Ok(self
            .display_bounds(&ids.into_iter().collect::<Vec<_>>())?
            .unwrap_or(self.scene.bounds))
    }
}
