window.__ModuleLoader__.load({
  id: 'dsh-region-screenshot',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-region-screenshot'
    const CHANNEL = '/dsh-region-screenshot'
    const isDesktopHost = () => globalThis.__DSH_HOST_PATHS__ !== undefined

    const zh = {
      'command.label': '截图',
      'command.description': '框选屏幕区域并添加到当前对话框',
      'popup.placeholder': '选择截图方式',
      'popup.empty': '没有可用的截图方式',
      'popup.noResults': '没有匹配的截图方式',
      'popup.group': '截图方式',
      'mode.keep.label': '包含 DSH 窗口',
      'mode.keep.detail': '保持窗口可见，也可以截取 DSH 界面',
      'mode.minimize.label': '临时最小化 DSH',
      'mode.minimize.detail': '隐藏 DSH 窗口，完成后自动恢复',
      'hint.keep': '拖动框选截图区域  •  Esc 取消',
      'hint.minimize': '拖动框选截图区域  •  Esc 取消  •  DSH 将在完成后恢复',
      'notice.busy': '已有一个截图流程正在进行',
      'notice.unsupported': '区域截图目前仅支持 Windows 桌面版',
      'notice.unavailable': '截图服务暂不可用，请确认已安装并启用插件的 Host 部分',
      'notice.invalid': '截图请求无效，请重试',
      'notice.timeout': '等待截图超时，已取消',
      'notice.tooLarge': '截图过大，无法添加',
      'notice.failed': '截图失败，请重试',
      'notice.attachmentRefused': '当前输入框无法接收图片，请先关闭菜单、弹窗或等待发送结束',
      'notice.imageUnsupported': '当前对话不接受 PNG 图片',
      'notice.imageCount': '一条消息最多添加 {count} 张图片',
      'notice.imageBytes': '截图（{size}）超过单张图片大小限制',
      'notice.imageTotal': '加入这张截图后，图片总大小超过限制',
      'notice.sessionUnavailable': '原对话已关闭，截图未添加',
      'notice.unknown': '截图未能完成，请重试',
    }

    const en = {
      'command.label': 'Screenshot',
      'command.description': 'Select a screen region and add it to this message',
      'popup.placeholder': 'Choose how to capture',
      'popup.empty': 'No capture modes are available',
      'popup.noResults': 'No matching capture mode',
      'popup.group': 'Capture mode',
      'mode.keep.label': 'Include DSH window',
      'mode.keep.detail': 'Keep the window visible, including when capturing DSH itself',
      'mode.minimize.label': 'Minimize DSH temporarily',
      'mode.minimize.detail': 'Hide DSH to capture what is behind it, then restore it',
      'hint.keep': 'Drag to capture a region  •  Esc to cancel',
      'hint.minimize': 'Drag to capture a region  •  Esc to cancel  •  DSH will be restored',
      'notice.busy': 'A screenshot is already in progress',
      'notice.unsupported': 'Region capture currently supports the Windows desktop app only',
      'notice.unavailable': 'Screenshot service is unavailable. Make sure the plugin Host is installed and enabled',
      'notice.invalid': 'Invalid screenshot request. Please try again',
      'notice.timeout': 'Screenshot timed out and was cancelled',
      'notice.tooLarge': 'The screenshot is too large to add',
      'notice.failed': 'Could not take the screenshot. Please try again',
      'notice.attachmentRefused': 'The composer cannot accept an image right now. Close menus or dialogs, or wait for sending to finish',
      'notice.imageUnsupported': 'This conversation does not accept PNG images',
      'notice.imageCount': 'A message can include up to {count} images',
      'notice.imageBytes': 'The screenshot ({size}) exceeds the per-image size limit',
      'notice.imageTotal': 'Adding this screenshot exceeds the total image size limit',
      'notice.sessionUnavailable': 'The original conversation closed, so the screenshot was not added',
      'notice.unknown': 'The screenshot could not be completed. Please try again',
    }

    /** Local outline glyph; no runtime import from a Harness Client package. */
    function ScreenshotIcon(props) {
      const size = props && props.size ? props.size : 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        className: props && props.className,
        style: { display: 'block', flex: 'none' },
      },
      h('path', { d: 'M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8' }),
      h('path', { d: 'M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8' }),
      h('path', { d: 'M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16' }),
      h('path', { d: 'M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16' }),
      h('rect', { x: 8, y: 8, width: 8, height: 8, rx: 1.25 }),
      h('path', { d: 'M10.5 12h3M12 10.5v3' }))
    }

    /** @param {number} bytes */
    function sizeText(bytes) {
      if (bytes >= 1024 * 1024) {
        const value = Math.round((bytes / (1024 * 1024)) * 10) / 10
        return `${value} MB`
      }
      if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
      return `${bytes} B`
    }

    return {
      inject: ['commandUi', 'locale', 'conversation', 'sessions', 'connection'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { zh, en }),
          'region-screenshot: dictionaries',
        )
        const t = ctx.locale.bind(NS)
        let capturing = false
        const captureController = new AbortController()
        // Earlier releases used an informational composer notice for success.
        // Notices are sticky in the composer, so remove only that retired copy
        // when the plugin reloads or before the next capture starts.
        const retiredSuccessNotices = new Set([
          '截图已添加到输入框',
          'Screenshot added to the message',
        ])
        const clearRetiredSuccessNotice = (input) => {
          const notices = input?.notices
          if (notices === undefined
            || typeof notices.getSnapshot !== 'function'
            || typeof notices.set !== 'function') return
          const current = notices.getSnapshot()
          if (current?.level === 'info' && retiredSuccessNotices.has(current.text)) notices.set(null)
        }
        const clearRetiredNoticesForLoadedSessions = () => {
          const ids = ctx.sessions.list?.getSnapshot?.()?.ids
          if (!Array.isArray(ids)) return
          for (const id of ids) {
            const scoped = ctx.sessions.scope(id)
            if (scoped === undefined) continue
            try {
              clearRetiredSuccessNotice(ctx.conversation.input.for(scoped))
            } catch {
              // A session may be between bindings; its next capture clears it.
            }
          }
        }
        clearRetiredNoticesForLoadedSessions()
        if (typeof ctx.sessions.list?.subscribe === 'function') {
          ctx.effect(
            () => ctx.sessions.list.subscribe(clearRetiredNoticesForLoadedSessions),
            'region-screenshot: retired notice cleanup',
          )
        }

        ctx.effect(
          () => () => {
            captureController.abort()
          },
          'region-screenshot: in-flight capture',
        )

        const notify = (sessionId, level, text) => {
          const scoped = ctx.sessions.scope(sessionId)
          if (scoped === undefined) return
          try {
            ctx.conversation.input.for(scoped).notify(level, text)
          } catch (error) {
            console.error('[dsh-region-screenshot] Could not surface a notice:', error)
          }
        }

        const errorText = (code, details) => {
          switch (code) {
            case 'unsupported-platform': return t('notice.unsupported')
            case 'unavailable':
            case 'helper-start-failed':
            case 'temporary-directory-failed': return t('notice.unavailable')
            case 'timeout': return t('notice.timeout')
            case 'capture-too-large':
            case 'capture-read-failed':
            case 'invalid-capture': return t('notice.failed')
            case 'busy': return t('notice.busy')
            case 'invalid-request': return t('notice.invalid')
            default: return t('notice.failed')
          }
        }

        const limits = (binding) => {
          try {
            const face = binding.session.projections.faceOf('imageLimits')
            return face && typeof face.getSnapshot === 'function' ? face.getSnapshot() : undefined
          } catch {
            return undefined
          }
        }

        const checkImageLimits = (binding, input, file) => {
          const projected = limits(binding)
          if (projected === undefined || projected === null) return undefined
          const mediaTypes = Array.isArray(projected.mediaTypes) ? projected.mediaTypes : []
          if (mediaTypes.length > 0 && !mediaTypes.includes(file.type)) {
            return { key: 'notice.imageUnsupported' }
          }
          const currentIds = input.state.getSnapshot().attachmentIds
          // ConversationController keeps this runtime-only Map. It is optional:
          // if a future DSH renames it, Host validation still enforces the same
          // limits at send time, and count checking below remains useful.
          const attachments = ctx.conversation.draftAttachments
          const images = []
          if (attachments !== undefined && typeof attachments.get === 'function') {
            for (const id of currentIds) {
              const attachment = attachments.get(id)
              if (attachment !== undefined && attachment.kind === 'image') images.push(attachment)
            }
          }
          if (typeof projected.maxImagesPerMessage === 'number'
            && images.length + 1 > projected.maxImagesPerMessage) {
            return { key: 'notice.imageCount', params: { count: projected.maxImagesPerMessage } }
          }
          if (typeof projected.maxImageBytes === 'number' && file.size > projected.maxImageBytes) {
            return { key: 'notice.imageBytes', params: { size: sizeText(projected.maxImageBytes) } }
          }
          if (typeof projected.maxMessageImageBytes === 'number') {
            const currentBytes = images.reduce((sum, attachment) => sum + (attachment.file?.size ?? 0), 0)
            if (currentBytes + file.size > projected.maxMessageImageBytes) {
              return { key: 'notice.imageTotal', params: { size: sizeText(projected.maxMessageImageBytes) } }
            }
          }
          return undefined
        }

        const addToComposer = (sessionId, value) => {
          const binding = ctx.sessions.binding(sessionId)
          const scoped = ctx.sessions.scope(sessionId)
          if (binding === undefined || scoped === undefined) {
            notify(sessionId, 'error', t('notice.sessionUnavailable'))
            return false
          }
          const input = ctx.conversation.input.for(scoped)
          const phase = input.state.getSnapshot().phase
          if (phase === 'adjudicating' || phase === 'submitting' || phase === 'sending') {
            notify(sessionId, 'error', t('notice.attachmentRefused'))
            return false
          }
          const file = new File([value.bytes], value.name, { type: 'image/png' })
          const refusedByLimit = checkImageLimits(binding, input, file)
          if (refusedByLimit !== undefined) {
            notify(sessionId, 'error', t(refusedByLimit.key, refusedByLimit.params))
            return false
          }
          const ordinary = binding.session.getSnapshot().subagent === null
          let drafts
          try {
            drafts = ctx.conversation.createDrafts(sessionId, [file], ordinary)
          } catch (error) {
            console.error('[dsh-region-screenshot] Could not create a draft image:', error)
            notify(sessionId, 'error', t('notice.failed'))
            return false
          }
          if (!input.addAttachments(drafts.map(draft => draft.id))) {
            ctx.conversation.releaseDraftAttachments(drafts)
            notify(sessionId, 'error', t('notice.attachmentRefused'))
            return false
          }
          return true
        }

        ctx.effect(
          () => ctx.commandUi.register({
            name: 'screenshot',
            label: () => t('command.label'),
            description: () => t('command.description'),
            icon: ScreenshotIcon,
            available: session => isDesktopHost() && !capturing && ctx.sessions.binding(session.sessionId) !== undefined,
            ui: {
              kind: 'popupSelect',
              searchLabels: () => ({
                placeholder: t('popup.placeholder'),
                empty: t('popup.empty'),
                noResults: t('popup.noResults'),
              }),
              options: async () => [
                {
                  id: 'keep',
                  label: t('mode.keep.label'),
                  detail: t('mode.keep.detail'),
                  group: { name: 'mode', label: t('popup.group') },
                },
                {
                  id: 'minimize',
                  label: t('mode.minimize.label'),
                  detail: t('mode.minimize.detail'),
                  group: { name: 'mode', label: t('popup.group') },
                },
              ],
              // popupSelect awaits onSelect before dismissing itself. Keep this
              // callback synchronous so the chooser disappears before the native
              // overlay freezes the desktop; run the capture independently.
              onSelect: (option, session) => {
                if (capturing) {
                  notify(session.sessionId, 'info', t('notice.busy'))
                  return
                }
                if (option.id !== 'keep' && option.id !== 'minimize') return
                capturing = true
                void (async () => {
                  try {
                    if (!isDesktopHost()) {
                      notify(session.sessionId, 'error', t('notice.unsupported'))
                      return
                    }
                    // Do not freeze the desktop for a composer that is already
                    // submitting or for a conversation that has just closed.
                    const scoped = ctx.sessions.scope(session.sessionId)
                    const binding = ctx.sessions.binding(session.sessionId)
                    if (scoped === undefined || binding === undefined) return
                    const input = ctx.conversation.input.for(scoped)
                    clearRetiredSuccessNotice(input)
                    const phase = input.state.getSnapshot().phase
                    if (phase === 'adjudicating' || phase === 'submitting' || phase === 'sending') {
                      notify(session.sessionId, 'error', t('notice.attachmentRefused'))
                      return
                    }
                    // onSelect returned synchronously above. Let DSH commit the
                    // dismissed popup and paint the clean composer before the
                    // helper freezes the desktop.
                    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
                      setTimeout(resolve, 120)
                    })))
                    let result
                    try {
                      result = await ctx.connection.rpc.call(
                        CHANNEL,
                        'capture',
                        { mode: option.id, hint: t(`hint.${option.id}`) },
                        captureController.signal,
                      )
                    } catch (error) {
                      console.error('[dsh-region-screenshot] Capture RPC failed:', error)
                      notify(session.sessionId, 'error', t('notice.unavailable'))
                      return
                    }
                    if (!result || result.ok !== true) {
                      console.error('[dsh-region-screenshot] Capture RPC was refused:', result && result.error)
                      notify(session.sessionId, 'error', t('notice.unavailable'))
                      return
                    }
                    const value = result.value
                    if (!value || typeof value !== 'object') {
                      notify(session.sessionId, 'error', t('notice.failed'))
                      return
                    }
                    if (value.status === 'cancelled') return
                    if (value.status === 'error') {
                      notify(session.sessionId, 'error', errorText(value.code))
                      return
                    }
                    if (value.status !== 'captured'
                      || !(value.bytes instanceof Uint8Array)
                      || typeof value.name !== 'string'
                      || !/^screenshot-[0-9-]+\.png$/.test(value.name)) {
                      notify(session.sessionId, 'error', t('notice.failed'))
                      return
                    }
                    addToComposer(session.sessionId, value)
                  } catch (error) {
                    console.error('[dsh-region-screenshot] Unexpected capture failure:', error)
                    notify(session.sessionId, 'error', t('notice.unknown'))
                  } finally {
                    capturing = false
                  }
                })()
              },
            },
          }),
          'region-screenshot: Screenshot command',
        )
      },
    }
  },
})
