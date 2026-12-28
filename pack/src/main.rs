use anyhow::{Result, bail};
use clap::{Parser, Subcommand};
use pack::{DEFAULT_SHARDS, MAX_SHARDS, build_with_shards, measure, previews, verify};
use std::path::{Path, PathBuf};
use std::time::Instant;

#[derive(Parser)]
#[command(about = "Package plastic-gib into encrypted shards and read one system at a time")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    Previews {
        source: PathBuf,
        output: PathBuf,
        #[arg(long)]
        candidates: bool,
    },
    Pack {
        #[arg(default_value = "outputs/plastic-gib")]
        source: PathBuf,
        output: Option<PathBuf>,
        keys: Option<PathBuf>,
        #[arg(long = "model", value_delimiter = ',')]
        models: Vec<String>,
        #[arg(long, default_value_t = DEFAULT_SHARDS as u32, value_parser = clap::value_parser!(u32).range(1..=MAX_SHARDS as i64))]
        shards: u32,
        #[arg(long, default_value_t = 1, value_parser = clap::value_parser!(u32).range(1..=4))]
        mib: u32,
    },
    Read {
        output: PathBuf,
        keys: PathBuf,
        model: String,
        system: String,
        #[arg(long)]
        stream: bool,
    },
    Verify {
        source: PathBuf,
        output: PathBuf,
        keys: PathBuf,
    },
}

fn main() -> Result<()> {
    let started = Instant::now();
    let args = std::env::args_os();
    let cli = if args.len() == 1 {
        Cli::parse_from(["pack", "pack"])
    } else {
        Cli::parse_from(args)
    };
    match cli.command {
        Command::Previews {
            source,
            output,
            candidates,
        } => {
            previews(&source, &output, candidates)?;
        }
        Command::Pack {
            source,
            output,
            keys,
            models,
            shards,
            mib,
        } => {
            let build = |output: &Path, keys: &Path| {
                build_with_shards(
                    &source,
                    output,
                    keys,
                    &models,
                    mib as usize * 1024 * 1024,
                    shards as usize,
                )
            };
            match (output, keys) {
                (Some(output), Some(keys)) => build(&output, &keys)?,
                (None, None) => {
                    std::fs::create_dir_all("outputs")?;
                    let dir = tempfile::Builder::new()
                        .prefix("pack-build.")
                        .rand_bytes(6)
                        .tempdir_in("outputs")?;
                    build(&dir.path().join("pack"), &dir.path().join("keys"))?;
                    println!("pack_build={}", dir.keep().display());
                }
                _ => bail!("Provide both output and keys directories or omit both"),
            }
        }
        Command::Read {
            output,
            keys,
            model,
            system,
            stream,
        } => {
            measure(&output, &keys, &model, &system, stream)?;
        }
        Command::Verify {
            source,
            output,
            keys,
        } => {
            verify(&source, &output, &keys)?;
        }
    }
    println!("elapsed_ms={}", started.elapsed().as_millis());
    Ok(())
}
