use std::{
    future::{Future, poll_fn},
    pin::pin,
    task::Poll,
};
use tauri::async_runtime::Receiver;

pub async fn unless_cancelled<T>(
    work: impl Future<Output = T>,
    mut cancelled: Receiver<()>,
) -> Option<T> {
    let mut work = pin!(work);
    poll_fn(|context| {
        if cancelled.poll_recv(context).is_ready() {
            Poll::Ready(None)
        } else {
            work.as_mut().poll(context).map(Some)
        }
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::unless_cancelled;
    use std::future::{pending, ready};
    use tauri::async_runtime::{block_on, channel};

    #[test]
    fn dropping_the_cancel_handle_stops_a_download() {
        block_on(async {
            let (cancel, cancelled) = channel(1);
            assert_eq!(unless_cancelled(ready(7), cancelled).await, Some(7));
            drop(cancel);

            let (cancel, cancelled) = channel(1);
            drop(cancel);
            assert_eq!(unless_cancelled(pending::<u8>(), cancelled).await, None);
        });
    }
}
