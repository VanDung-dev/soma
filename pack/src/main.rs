use anyhow::Result;
use clap::{Parser, Subcommand};
use plastic_pack::{DEFAULT_SHARDS, MAX_SHARDS, build_with_shards, measure, previews, verify};
use std::path::PathBuf;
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
        source: PathBuf,
        output: PathBuf,
        keys: PathBuf,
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
    match Cli::parse().command {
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
            build_with_shards(
                &source,
                &output,
                &keys,
                &models,
                mib as usize * 1024 * 1024,
                shards as usize,
            )?;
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
