use serde::{
    Deserialize, Deserializer,
    de::{Error, MapAccess, Visitor, value::MapAccessDeserializer},
};
use serde_json::Value;
use std::{collections::HashSet, fmt, marker::PhantomData};

pub(super) struct Object<T>(pub(super) T);

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Object<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Fields<T>(PhantomData<T>);
        impl<'de, T: Deserialize<'de>> Visitor<'de> for Fields<T> {
            type Value = Object<T>;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("an object")
            }
            fn visit_map<A: MapAccess<'de>>(self, map: A) -> Result<Self::Value, A::Error> {
                T::deserialize(MapAccessDeserializer::new(map)).map(Object)
            }
        }
        deserializer.deserialize_map(Fields(PhantomData))
    }
}

pub(super) fn read<'a, T: Deserialize<'a>>(value: &'a Value) -> Option<T> {
    Object::deserialize(value).ok().map(|Object(fields)| fields)
}

pub(super) fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

pub(super) fn unique<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<&'de str>>, D::Error> {
    let items = Vec::deserialize(deserializer)?;
    if items.iter().collect::<HashSet<_>>().len() != items.len() {
        return Err(D::Error::custom("repeated value"));
    }
    Ok(Some(items))
}
