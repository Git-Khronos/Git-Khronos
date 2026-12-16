use super::*;
use std::time::{Duration, Instant};
use tokio::sync::{Mutex as AsyncMutex, mpsc};

// A slow screen blocks only its PTY reader. Keep control frames in the same
// FIFO so that a final partial batch cannot be overtaken by exit or failure.
const CAPACITY: usize = 32;
pub(super) const CHUNK: usize = 8192;
pub(super) enum Frame {
    Bytes(Vec<u8>),
    Exit,
    Interrupted,
}

pub(super) struct Stream {
    owner: Option<String>,
    receiver: AsyncMutex<mpsc::Receiver<Frame>>,
    touched: Mutex<Instant>,
}

impl Stream {
    pub(super) fn new(owner: Option<String>) -> (mpsc::Sender<Frame>, Arc<Self>) {
        let (sender, receiver) = mpsc::channel(CAPACITY);
        (
            sender,
            Arc::new(Self {
                owner,
                receiver: AsyncMutex::new(receiver),
                touched: Mutex::new(Instant::now()),
            }),
        )
    }

    async fn batch(&self) -> Result<BinaryBody, AppError> {
        let mut reader = self.receiver.try_lock().map_err(|_| transfer_error())?;
        *self.touched.lock().map_err(state_error)? = Instant::now();
        let mut frames = Vec::new();
        match tokio::time::timeout(
            Duration::from_secs(2),
            reader.recv_many(&mut frames, CAPACITY),
        )
        .await
        {
            Err(_) => return Ok(BinaryBody(vec![0])), // idle, still attached
            Ok(0) => return Err(transfer_error()),
            Ok(_) => {}
        }
        let mut bytes = vec![1]; // data
        for frame in frames {
            match frame {
                Frame::Bytes(data) => bytes.extend(data),
                Frame::Exit => bytes[0] = 2,
                Frame::Interrupted => bytes[0] = 3,
            }
        }
        Ok(BinaryBody(bytes))
    }
}

// Reclaim abandoned opens and streams whose renderer disappeared mid-read.
// Removing the receiver also wakes a producer blocked on a full queue.
pub(super) fn expire(app: AppHandle, id: String) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(60)).await;
            {
                let state = app.state::<AppState>();
                let Ok(mut streams) = state.streams.lock() else {
                    return;
                };
                let Some(stream) = streams.get(&id) else {
                    return;
                };
                if stream
                    .touched
                    .lock()
                    .is_ok_and(|at| at.elapsed() < Duration::from_secs(60))
                {
                    continue;
                }
                streams.remove(&id);
            }
            let _ = close_terminal(id, app).await;
            return;
        }
    });
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub(crate) async fn read_terminal_output(
    session_id: String,
    request_id: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<BinaryBody, AppError> {
    let stream = state
        .streams
        .lock()
        .map_err(state_error)?
        .get(&session_id)
        .filter(|s| s.owner == request_id)
        .cloned()
        .ok_or_else(transfer_error)?;
    let batch = stream.batch().await?;
    if batch.0[0] >= 2 {
        state
            .streams
            .lock()
            .map_err(state_error)?
            .remove(&session_id);
    }
    Ok(batch)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_fifo_drains_exact_bursts_before_exit() {
        for mib in [1, 10, 1, 10] {
            let (tx, stream) = Stream::new(Some("owner".into()));
            let length = mib * 1024 * 1024;
            let source: Vec<u8> = (0..length).map(|i| (i % 251) as u8).collect();
            let mut chunks = source.chunks(CHUNK);
            for chunk in chunks.by_ref().take(CAPACITY) {
                tx.try_send(Frame::Bytes(chunk.to_vec())).ok().unwrap();
            }
            assert!(matches!(
                tx.try_send(Frame::Bytes(vec![0])),
                Err(mpsc::error::TrySendError::Full(_))
            ));
            std::thread::scope(|scope| {
                scope.spawn(move || {
                    for chunk in chunks {
                        assert!(tx.blocking_send(Frame::Bytes(chunk.to_vec())).is_ok());
                    }
                    assert!(tx.blocking_send(Frame::Exit).is_ok());
                });
                tauri::async_runtime::block_on(async {
                    let mut received = Vec::new();
                    loop {
                        let batch = stream.batch().await.unwrap().0;
                        assert!(batch.len() <= CHUNK * CAPACITY + 1);
                        received.extend_from_slice(&batch[1..]);
                        if batch[0] == 2 {
                            break;
                        }
                        assert_eq!(batch[0], 1);
                    }
                    assert!(source == received);
                });
            });
        }
    }

    #[test]
    fn refuses_concurrent_reads_and_distinguishes_interruption_from_exit() {
        let (tx, stream) = Stream::new(None);
        tauri::async_runtime::block_on(async {
            let guard = stream.receiver.lock().await;
            assert!(stream.batch().await.is_err());
            drop(guard);
            assert!(tx.try_send(Frame::Bytes(vec![65])).is_ok());
            assert!(tx.try_send(Frame::Interrupted).is_ok());
            assert_eq!(stream.batch().await.unwrap().0, [3, 65]);
            drop(tx);
            assert!(stream.batch().await.is_err());
        });
    }
}
