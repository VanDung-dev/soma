#!/usr/bin/env bash
# desktop-release.sh find <asset>...       Print the tag for the app version if its release has none of these assets.
# desktop-release.sh publish <tag> <dir>   Upload the assets in <dir>, then the updater manifest once both platforms are there.
set -eo pipefail

repository=${GITHUB_REPOSITORY:?}
updater_assets=(
  Soma-windows-x64-setup.exe Soma-windows-x64-setup.exe.sig
  Soma-macos-arm64.app.tar.gz Soma-macos-arm64.app.tar.gz.sig
)

# Prints "<name> <state> <digest>" lines. Status 3 means the release does not exist.
list_assets() {
  local output
  if output=$(gh release view "$1" --repo "$repository" --json assets \
    --jq '.assets[] | "\(.name) \(.state) \(.digest)"' 2>&1); then
    printf '%s\n' "$output"
  elif [[ "$output" == 'release not found' ]]; then
    return 3
  else
    printf '%s\n' "$output" >&2
    return 1
  fi
}

find_tag() {
  local version tag remote listed name found=0
  version=$(node scripts/release-version.mjs)
  tag=v$version
  remote=$(git ls-remote --tags origin "refs/tags/$tag")
  if [[ -z "$remote" ]]; then
    echo "::notice::Tag $tag does not exist. Building the selected branch without publishing." >&2
    return
  fi
  listed=$(list_assets "$tag") || (($? == 3)) || return 1
  for name in "$@"; do
    if grep -q "^$name " <<< "$listed"; then found=$((found + 1)); fi
  done
  if ((found == $#)); then
    echo "::notice::$tag already has this platform. Building the selected branch without publishing." >&2
  elif ((found > 0)); then
    echo "::error::$tag has only some of: $*. Re-run the failed publish job, or delete them from the release first." >&2
    return 1
  else
    echo "::notice::Building $tag to publish it." >&2
    echo "$tag"
  fi
}

publish() {
  local tag=$1 directory=$2 listed file name existing digest manifest
  local files=("$directory"/Soma-*) pending=() release_args=() patterns=()

  if listed=$(list_assets "$tag"); then
    for file in "${files[@]}"; do
      name=${file##*/}
      existing=$(grep "^$name " <<< "$listed" || true)
      digest=$(sha256sum "$file")
      if [[ -z "$existing" ]]; then
        pending+=("$file")
      elif [[ "$existing" != "$name uploaded sha256:${digest%% *}" ]]; then
        echo "::error::Release $tag already has a different or incomplete asset: $name" >&2
        return 1
      fi
    done
    for file in "${pending[@]}"; do
      gh release upload "$tag" --repo "$repository" "$file"
    done
  elif (($? == 3)); then
    if [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+- ]]; then
      release_args+=(--prerelease)
    fi
    gh release create "$tag" --repo "$repository" --verify-tag \
      --title "Soma $tag" --generate-notes "${release_args[@]}" "${files[@]}"
  else
    return 1
  fi

  listed=$(list_assets "$tag")
  if grep -q '^soma-update.json ' <<< "$listed"; then return; fi
  for name in "${updater_assets[@]}"; do
    if ! grep -q "^$name uploaded " <<< "$listed"; then
      echo "::notice::$tag still needs the other platform. In-app updates start once it is published." >&2
      return
    fi
    patterns+=(--pattern "$name")
  done
  manifest=$(mktemp -d)
  gh release download "$tag" --repo "$repository" --dir "$manifest" "${patterns[@]}"
  node "$(dirname "$0")/desktop-update-manifest.mjs" "$tag" "$repository" "$manifest" > "$manifest/soma-update.json"
  gh release upload "$tag" --repo "$repository" "$manifest/soma-update.json"
}

case "$1" in
  find) shift; find_tag "$@" ;;
  publish) publish "$2" "$3" ;;
  *) echo 'Expected find or publish' >&2; exit 1 ;;
esac
