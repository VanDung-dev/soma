use super::{CatalogHierarchy, Structure};
use icu_collator::{Collator, CollatorBorrowed, options::CollatorOptions};
use icu_normalizer::DecomposingNormalizer;
use icu_properties::{
    CodePointMapData, CodePointSetData,
    props::{Diacritic, GeneralCategory, GeneralCategoryGroup},
};
use std::{collections::HashMap, sync::OnceLock};

pub fn normalize(value: &str) -> String {
    let lower = value.to_lowercase();
    let decomposed = DecomposingNormalizer::new_nfd().normalize(&lower);
    let diacritics = CodePointSetData::new::<Diacritic>();
    let categories = CodePointMapData::<GeneralCategory>::new();
    let mut result = String::new();
    let mut space = false;
    for mut ch in decomposed.chars() {
        if diacritics.contains(ch) {
            continue;
        }
        if ch == 'đ' {
            ch = 'd';
        }
        let category = categories.get(ch);
        if GeneralCategoryGroup::Letter.contains(category)
            || GeneralCategoryGroup::Number.contains(category)
        {
            if space {
                result.push(' ');
                space = false;
            }
            result.push(ch);
        } else if !result.is_empty() {
            space = true;
        }
    }
    result
}

struct Entry {
    exact: Vec<String>,
    text: String,
}

fn collator(locale: &str) -> Result<CollatorBorrowed<'static>, String> {
    let locale: icu_locale_core::Locale = locale
        .parse()
        .map_err(|e| format!("Collation locale: {e}"))?;
    Collator::try_new(locale.into(), CollatorOptions::default())
        .map_err(|e| format!("Collation: {e}"))
}

fn ranked_matches<'a, T>(query: &str, entries: impl Iterator<Item = (&'a Entry, T)>) -> Vec<T> {
    let query = normalize(query);
    let words: Vec<_> = query
        .split_whitespace()
        .map(memchr::memmem::Finder::new)
        .collect();
    let mut matches = Vec::new();
    let mut other = Vec::new();
    if !words.is_empty() {
        for (entry, hit) in entries {
            let text = entry.text.as_bytes();
            if words.iter().all(|word| {
                word.find_iter(text)
                    .any(|start| start == 0 || text[start - 1] == b' ')
            }) {
                if entry.exact.contains(&query) {
                    matches.push(hit);
                } else {
                    other.push(hit);
                }
            }
        }
    }
    matches.extend(other);
    matches
}

pub(super) enum SearchHit {
    Structure(usize),
    Target(usize),
}
#[derive(Default)]
pub(super) struct SearchIndex {
    order: Vec<usize>,
    entries: Vec<Entry>,
    target_entries: OnceLock<Vec<Entry>>,
    loaded_targets: Vec<usize>,
}
impl SearchIndex {
    pub(super) fn clear(&mut self) {
        self.order.clear();
        self.entries.clear();
        self.loaded_targets.clear();
    }
    pub(super) fn rebuild(
        &mut self,
        host_locale: &str,
        structures: &[Structure],
        structure_index: &HashMap<String, usize>,
        hierarchy: &CatalogHierarchy,
    ) -> Result<(), String> {
        let vietnamese = collator("vi")?;
        let host = collator(host_locale)?;
        let labels: Vec<_> = structures
            .iter()
            .map(|p| hierarchy.structure_label(p))
            .collect();
        self.order = (0..structures.len()).collect();
        self.order.sort_by(|a, b| {
            vietnamese
                .compare(&labels[*a].vi, &labels[*b].vi)
                .then_with(|| {
                    host.compare(&structures[*a].source_object, &structures[*b].source_object)
                })
        });
        self.entries = structures
            .iter()
            .enumerate()
            .map(|(i, part)| {
                let names = hierarchy.label(&part.source_name);
                let sides = match part.laterality.as_str() {
                    "left" => Some(["trai", "left"]),
                    "right" => Some(["phai", "right"]),
                    _ => None,
                };
                let exact = [&part.source_name, &names.vi, &names.en]
                    .into_iter()
                    .flat_map(|name| {
                        let base = normalize(name);
                        let mut values = vec![base.clone()];
                        if let Some(sides) = sides {
                            for side in sides {
                                values.push(format!("{base} {side}"));
                            }
                        }
                        values
                    })
                    .collect();
                Entry {
                    exact,
                    text: normalize(&format!(
                        "{} {} {} {} {}",
                        labels[i].vi,
                        labels[i].en,
                        part.source_name,
                        part.latin,
                        part.source_object
                    )),
                }
            })
            .collect();
        self.loaded_targets = hierarchy
            .targets()
            .filter(|(_, target)| {
                CatalogHierarchy::ids(target)
                    .iter()
                    .any(|id| structure_index.contains_key(id))
            })
            .map(|(i, _)| i)
            .collect();
        Ok(())
    }

    fn target_entries(&self, hierarchy: &CatalogHierarchy) -> &[Entry] {
        self.target_entries.get_or_init(|| {
            hierarchy
                .targets()
                .map(|(_, target)| target)
                .map(|target| {
                    let names = hierarchy.target_label(target);
                    let exact: Vec<_> = [&target.source_name, &names.vi, &names.en]
                        .into_iter()
                        .map(|name| normalize(name))
                        .collect();
                    let text = exact.join(" ");
                    Entry { exact, text }
                })
                .collect()
        })
    }

    pub(super) fn identities<'a>(&self, structures: &'a [Structure]) -> Vec<&'a str> {
        self.order
            .iter()
            .map(|i| structures[*i].source_id.as_str())
            .collect()
    }

    pub(super) fn search_hits(&self, query: &str, hierarchy: &CatalogHierarchy) -> Vec<SearchHit> {
        let entries = self
            .order
            .iter()
            .map(|i| (&self.entries[*i], SearchHit::Structure(*i)))
            .chain(
                self.loaded_targets
                    .iter()
                    .map(|i| (&self.target_entries(hierarchy)[*i], SearchHit::Target(*i))),
            );
        ranked_matches(query, entries)
    }
}
