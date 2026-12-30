//! Shared storage, API and versioned plugin protocol. Engines live in worker binaries.
pub mod auth;
pub mod config;
pub mod error;
pub mod handlers;
pub mod plugins;
pub mod safetensors;
pub mod sql;
pub mod storage;
pub mod thumbs;
pub mod transcode;
