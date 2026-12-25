use crate::{metadata::Structure, terminology::Names};
use serde::Serialize;

#[derive(Serialize)]
pub struct ModelView<'a> {
    pub(crate) path: &'a str,
    pub(crate) scope: &'a str,
    pub(crate) sha256: &'a str,
}

#[derive(Serialize)]
pub struct TargetView<'a> {
    pub id: &'a str,
    pub source_name: &'a str,
    pub names: Names,
    pub count: usize,
    pub parent_id: Option<&'a str>,
    pub model: Option<ModelView<'a>>,
}

#[derive(Serialize)]
pub struct StructureRow<'a> {
    pub source_id: &'a str,
    pub names: Names,
    pub latin: &'a str,
}

#[derive(Serialize)]
pub struct StructureDetail<'a> {
    #[serde(flatten)]
    pub structure: &'a Structure,
    pub names: Names,
    pub collection_names: Vec<Names>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum SearchRow<'a> {
    Structure(StructureRow<'a>),
    Target(TargetView<'a>),
}

#[derive(Serialize)]
pub struct SearchPage<'a> {
    pub total: usize,
    pub items: Vec<SearchRow<'a>>,
}

#[derive(Serialize)]
pub struct FolderView<'a> {
    pub target: TargetView<'a>,
    pub visible: usize,
    pub children: Vec<FolderView<'a>>,
    pub structures: Vec<StructureRow<'a>>,
    pub more: bool,
    pub limit: usize,
    pub total: usize,
}
