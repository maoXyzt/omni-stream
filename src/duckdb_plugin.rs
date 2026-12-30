//! Dedicated, single-use DuckDB executable. Only this binary links the engine.
#[cfg(test)]
use omni_stream::config;
use omni_stream::{
  error,
  plugins::{
    self, Kind,
    duckdb::{Operation, RESULT_LIMIT, Reply, Request},
  },
  sql,
};
#[path = "sql/exec.rs"]
mod exec;

fn execute(request: Request) -> Reply {
  let Ok(conn) = duckdb::Connection::open_in_memory() else {
    return Reply::SetupFailed;
  };
  // Only report the extension stage; session SQL may include credentials.
  let mut setup = request.setup.as_str();
  if let Some(rest) = setup.strip_prefix(sql::session::HTTPFS_SETUP) {
    if conn.execute_batch(sql::session::HTTPFS_SETUP).is_err() {
      return Reply::HttpfsUnavailable;
    }
    setup = rest;
  }
  if conn.execute_batch(setup).is_err() {
    return Reply::SetupFailed;
  }
  match request.operation {
    Operation::Query { sql, max_rows } => match exec::run_query(&conn, &sql, max_rows) {
      Ok(result) => Reply::Rows(result),
      Err(error::AppError::Query(message)) => Reply::Failed(message),
      Err(_) => Reply::TooLarge,
    },
    Operation::Convert { copy_sql } => match conn.execute(&copy_sql, []) {
      Ok(count) => Reply::Converted(count as u64),
      Err(e) => Reply::Failed(e.to_string()),
    },
  }
}

fn main() -> anyhow::Result<()> {
  let request = plugins::receive(Kind::DuckDb)?;
  let reply = execute(request);
  match plugins::encode(&reply, RESULT_LIMIT) {
    Ok(data) => plugins::send(&data),
    Err(_) => plugins::send(&serde_json::to_vec(&Reply::TooLarge)?),
  }
}
