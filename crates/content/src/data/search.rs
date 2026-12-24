use super::{CatalogHierarchy, Names, Structure, names, structure_names, target_names};
use icu_collator::{
    Collator, CollatorBorrowed, CollatorPreferences,
    options::{AlternateHandling, CollatorOptions, MaxVariable, Strength},
    preferences::CollationNumericOrdering,
};
use icu_normalizer::DecomposingNormalizer;
use icu_properties::{
    CodePointMapData, CodePointSetData,
    props::{Diacritic, GeneralCategory, GeneralCategoryGroup},
};
use std::{
    collections::{HashMap, HashSet},
    sync::OnceLock,
};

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

fn collator(locale: &str, base: bool) -> Result<CollatorBorrowed<'static>, String> {
    let locale: icu_locale_core::Locale = locale
        .parse()
        .map_err(|e| format!("Collation locale: {e}"))?;
    let mut preferences: CollatorPreferences = locale.into();
    let mut options = CollatorOptions::default();
    if base {
        preferences.numeric_ordering = Some(CollationNumericOrdering::True);
        options.strength = Some(Strength::Primary);
        options.alternate_handling = Some(AlternateHandling::Shifted);
        options.max_variable = Some(MaxVariable::Punctuation);
    }
    Collator::try_new(preferences, options).map_err(|e| format!("Collation: {e}"))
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
    alphabetical: [Vec<usize>; 2],
    entries: Vec<Entry>,
    target_entries: OnceLock<Vec<Entry>>,
    loaded_targets: Vec<usize>,
}
impl SearchIndex {
    pub(super) fn clear(&mut self) {
        self.order.clear();
        self.entries.clear();
        self.loaded_targets.clear();
        self.alphabetical = [Vec::new(), Vec::new()];
    }
    pub(super) fn rebuild(
        &mut self,
        host_locale: &str,
        structures: &[Structure],
        structure_index: &HashMap<String, usize>,
        hierarchy: &CatalogHierarchy,
    ) -> Result<(), String> {
        let collators = [
            collator("vi", false)?,
            collator("vi", true)?,
            collator("en", true)?,
            collator(host_locale, false)?,
        ];
        let compare = |a: &str, b: &str, mode: usize| collators[mode].compare(a, b);
        let labels: Vec<_> = structures
            .iter()
            .map(|p| structure_names(&p.source_name, &p.laterality))
            .collect();
        self.rebuild_order(structures, &labels, compare);
        self.entries = structures
            .iter()
            .enumerate()
            .map(|(i, part)| {
                let names = names(&part.source_name);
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

    fn rebuild_order(
        &mut self,
        structures: &[Structure],
        labels: &[Names],
        compare: impl Fn(&str, &str, usize) -> std::cmp::Ordering,
    ) {
        self.order = (0..structures.len()).collect();
        self.order.sort_by(|a, b| {
            compare(&labels[*a].vi, &labels[*b].vi, 0).then_with(|| {
                compare(
                    &structures[*a].source_object,
                    &structures[*b].source_object,
                    3,
                )
            })
        });
        let letter = CodePointMapData::<GeneralCategory>::new();
        for language in 0..2 {
            let label = |i: usize| {
                if language == 0 {
                    &labels[i].vi
                } else {
                    &labels[i].en
                }
            };
            let has_letters: Vec<_> = (0..labels.len())
                .map(|i| {
                    label(i)
                        .chars()
                        .any(|c| GeneralCategoryGroup::Letter.contains(letter.get(c)))
                })
                .collect();
            self.alphabetical[language] = self.order.clone();
            self.alphabetical[language].sort_by(|a, b| {
                has_letters[*b]
                    .cmp(&has_letters[*a])
                    .then_with(|| compare(label(*a), label(*b), language + 1))
            });
        }
    }

    fn target_entries(&self, hierarchy: &CatalogHierarchy) -> &[Entry] {
        self.target_entries.get_or_init(|| {
            hierarchy
                .targets()
                .map(|(_, target)| target)
                .map(|target| {
                    let names = target_names(&target.source_name, &target.title);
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

    pub(super) fn search(
        &self,
        hierarchy: &CatalogHierarchy,
        query: &str,
        language: &str,
    ) -> Vec<SearchHit> {
        if query.trim().is_empty() {
            return self.alphabetical[usize::from(language == "en")]
                .iter()
                .copied()
                .map(SearchHit::Structure)
                .collect();
        }
        self.search_hits(query, hierarchy)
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

    pub(super) fn search_targets(
        &self,
        hierarchy: &CatalogHierarchy,
        query: &str,
        language: &str,
        ids: &[String],
    ) -> Result<Vec<SearchHit>, String> {
        let ids: HashSet<_> = ids.iter().map(String::as_str).collect();
        let candidates = hierarchy
            .targets()
            .filter(|(_, target)| {
                ids.contains(target.id.as_str()) && !CatalogHierarchy::ids(target).is_empty()
            })
            .map(|(i, _)| i);
        let matches = if query.trim().is_empty() {
            let en = language == "en";
            let order = collator(if en { "en" } else { "vi" }, true)?;
            let mut rows: Vec<_> = candidates.map(|i| (i, hierarchy.target_at(i))).collect();
            rows.sort_by(|(_, a), (_, b)| {
                if en {
                    order.compare(&a.names.en, &b.names.en)
                } else {
                    order.compare(&a.names.vi, &b.names.vi)
                }
            });
            rows.into_iter().map(|(i, _)| i).collect()
        } else {
            ranked_matches(
                query,
                candidates.map(|i| (&self.target_entries(hierarchy)[i], i)),
            )
        };
        Ok(matches.into_iter().map(SearchHit::Target).collect())
    }

    pub(super) fn search_structures(
        &self,
        structures: &[Structure],
        query: &str,
        language: &str,
        ids: &[String],
    ) -> Vec<SearchHit> {
        let ids: HashSet<_> = ids.iter().map(String::as_str).collect();
        let in_scope = |i: &usize| ids.contains(structures[*i].source_id.as_str());
        let matches: Vec<_> = if query.trim().is_empty() {
            self.alphabetical[usize::from(language == "en")]
                .iter()
                .copied()
                .filter(in_scope)
                .collect()
        } else {
            ranked_matches(
                query,
                self.order
                    .iter()
                    .copied()
                    .filter(in_scope)
                    .map(|i| (&self.entries[i], i)),
            )
        };
        matches.into_iter().map(SearchHit::Structure).collect()
    }
}
