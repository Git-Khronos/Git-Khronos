use super::*;
use git_khronos_git_core::{
    gitlab_merge_requests::{
        GitLabMergeRequestDetails, GitLabMergeRequestProject,
        load_gitlab_merge_request_details_with,
    },
    gitlab_note::{GitLabNoteWriter, invalid_note, uncertain_note, validate_note},
};

pub(super) struct NoteSession {
    writer: GitLabNoteWriter,
    pending: Option<(Instant, GitLabNotePreview)>,
}

#[derive(Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GitLabNotePreview {
    token: String,
    details: GitLabMergeRequestDetails,
    body: String,
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn connect_gitlab_note_account(
    request: GitLabConnectRequest,
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<GitLabConnection, AppError> {
    main_label(window.label())?;
    let (cancellation, operation) = register_active_operation(&app, request.operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _operation = operation;
        let state = app.state::<GitLabAccounts>();
        let reservation = state.reserve()?;
        let instance = core::GitLabInstance::parse(&request.origin)?;
        let mut reader = core::GitLabHttpsTransport::new(instance.clone(), &request.token)?;
        let writer = GitLabNoteWriter::new(instance.clone(), &request.token)?;
        drop(request.token);
        let account = core::load_gitlab_account_with(&mut reader, &instance, &cancellation)?;
        reservation.finish_with_writer(
            instance,
            account,
            Box::new(reader),
            None,
            Some(NoteSession {
                writer,
                pending: None,
            }),
            &cancellation,
        )
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn prepare_gitlab_note(
    scope: GitLabMergeRequestScope,
    iid: String,
    global_id: String,
    body: String,
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<GitLabNotePreview, AppError> {
    main_label(window.label())?;
    let (cancellation, operation) = register_active_operation(&app, scope.operation_id.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _operation = operation;
        let state = app.state::<GitLabAccounts>();
        let session = state.get(&scope.connection_id)?;
        let mut notes = session
            .notes
            .as_ref()
            .ok_or_else(invalid_note)?
            .try_lock()
            .map_err(|_| busy())?;
        notes.pending = None;
        let details = merge_request_read(
            &state,
            scope,
            &cancellation,
            |transport, instance, account, project, cancellation| {
                load_gitlab_merge_request_details_with(
                    transport,
                    instance,
                    account,
                    project,
                    &iid,
                    cancellation,
                )
            },
        )?;
        validate_note(&details, &body)?;
        if details.global_id.as_ref() != Some(&global_id) {
            return Err(invalid_note());
        }
        let preview = GitLabNotePreview {
            token: identifier()?,
            details,
            body,
        };
        notes.pending = Some((Instant::now(), preview.clone()));
        Ok(preview)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub fn discard_gitlab_note(
    connection_id: String,
    token: String,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, GitLabAccounts>,
) -> Result<(), AppError> {
    main_label(window.label())?;
    let session = state.get(&connection_id)?;
    let mut notes = session
        .notes
        .as_ref()
        .ok_or_else(invalid_note)?
        .try_lock()
        .map_err(|_| busy())?;
    if notes
        .pending
        .as_ref()
        .is_some_and(|(_, plan)| plan.token == token)
    {
        notes.pending = None;
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn submit_gitlab_note(
    connection_id: String,
    token: String,
    operation_id: String,
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<String, AppError> {
    main_label(window.label())?;
    let (cancellation, operation) = register_active_operation(&app, operation_id.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _operation = operation;
        let state = app.state::<GitLabAccounts>();
        let session = state.get(&connection_id)?;
        let mut notes = session
            .notes
            .as_ref()
            .ok_or_else(invalid_note)?
            .try_lock()
            .map_err(|_| busy())?;
        if !notes
            .pending
            .as_ref()
            .is_some_and(|(_, plan)| plan.token == token)
        {
            return Err(invalid_note());
        }
        let (created, plan) = notes.pending.take().ok_or_else(invalid_note)?;
        if created.elapsed() >= Duration::from_secs(600) {
            return Err(invalid_note());
        }
        let lease = session.begin(&operation_id, &cancellation)?;
        let mut reader = session.transport.try_lock().map_err(|_| busy())?;
        let mut transport = LeasedTransport {
            lease: &lease,
            inner: reader.as_mut(),
        };
        let project = GitLabMergeRequestProject {
            id: plan.details.project.id.clone(),
            full_path: plan.details.project.full_path.clone(),
        };
        let current = load_gitlab_merge_request_details_with(
            &mut transport,
            &session.instance,
            &session.view.account,
            &project,
            &plan.details.entry.iid,
            &cancellation,
        )?;
        if current != plan.details {
            return Err(invalid_note());
        }
        lease.check()?;
        let id = notes.writer.submit(&current, &plan.body, &cancellation)?;
        lease.check().map_err(|_| uncertain_note())?;
        Ok(id)
    })
    .await
    .map_err(|_| uncertain_note())?
}
