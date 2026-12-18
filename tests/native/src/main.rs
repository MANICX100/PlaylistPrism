//! Optimistic native messaging baseline. Reuse the input JSON rather than re-encoding it.
use serde_json::value::RawValue;
use std::io::{self, Read, Write};

fn main() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut bytes = Vec::new();
    let mut size = [0; 4];
    while input.read_exact(&mut size).is_ok() {
        bytes.resize(u32::from_ne_bytes(size) as usize, 0);
        input.read_exact(&mut bytes)?;
        let rows: Vec<&RawValue> = serde_json::from_slice(&bytes)?;
        let mut batch = String::with_capacity(64000);
        for row in rows {
            let line = row.get();
            if !batch.is_empty() && batch.len() + line.len() + 1 > 64000 {
                write_frame(&mut output, &batch)?;
                batch.clear();
            }
            batch.push_str(line);
            batch.push('\n');
        }
        write_frame(&mut output, &batch)?;
        output.flush()?;
    }
    Ok(())
}

fn write_frame(out: &mut impl Write, batch: &str) -> io::Result<()> {
    let value = serde_json::to_vec(batch)?;
    out.write_all(&(value.len() as u32).to_ne_bytes())?;
    out.write_all(&value)
}
