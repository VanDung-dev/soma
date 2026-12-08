use crate::model_archive;
use js_sys::{Function, Uint8Array};
use std::io;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn unpack_model_archive(bytes: Uint8Array, save: Function) -> Result<(), JsValue> {
    model_archive::unpack(bytes.to_vec().as_slice(), |name, file| {
        let mut member = Vec::new();
        file.read_to_end(&mut member)?;
        let name = JsValue::from_str(name);
        let decoded = Uint8Array::from(member.as_slice());
        save.call2(&JsValue::UNDEFINED, &name, decoded.as_ref())
            .map_err(|_| io::Error::other("Could not receive model archive member"))?;
        Ok(())
    })
    .map_err(|error| JsValue::from_str(&error.to_string()))
}
