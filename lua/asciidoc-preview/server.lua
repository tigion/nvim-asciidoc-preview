local config = require('asciidoc-preview.config')
local notify = require('asciidoc-preview.notify')
local commands = require('asciidoc-preview.config').commands

---@class asciidoc-preview.server
local M = {}

---Executes a command depending on whether the server is running or not.
--
-- NOTE: execute command with:
-- - io.popen(...)
--   - can read command output
--     - local handle = io.popen(command)
--     - local read = handle:read("*a")
-- - os.execute(...)
-- - execute('! ...')
-- - vim.api.nvim_command(...)
-- - vim.fn.jobstart(...) -> prefer vim.system() in Lua
-- - vim.system(...)
--
---@param cmd string The command to execute.
---@param server_must_run? boolean Whether the server must be running.
local function exec_command(cmd, server_must_run)
  server_must_run = server_must_run or true
  if M.is_running() == server_must_run then
    io.popen(cmd)
    -- os.execute(cmd)
    -- vim.system({ ... }, { detach = true }) -- needs separated arguments ('curl -s ...' -> { 'curl', '-s', ... })
  end
end

---Checks if the server is running.
---The correct server is validated with a simple Hi message.
---@return boolean?
function M.is_running()
  local handle = io.popen(commands.get_hi)
  if handle then
    local read = handle:read('*a')
    if read and read ~= '' and vim.json.decode(read)['hi'] == config.server.hi then
      return true
    else
      return false
    end
  end
  return nil
end

---Starts the server if it is not running.
function M.start()
  -- exec_command(command.start, false)
  if M.is_running() then
    notify.info('The preview server is already running.')
  else
    -- print('AsciiDocPreview: Starting ...')
    local live = config.options.preview.refresh == config.REFRESHES.LIVE
    os.execute(commands.start .. (live and ' --live' or ''))
    vim.wait(5000, M.is_running) -- Give server some time to start

    -- NOTE: With `io.popen()` nvim hangs sometimes
    --
    -- local handle = io.popen(command.start)
    -- if handle then
    --   -- read first output line => server is started
    --   local read = handle:read '*l'
    --   -- print(read)
    -- end
  end
end

-- Keep only the most recent update while a previous request is in flight.
local sending = false
local pending

---Stops the server.
function M.stop()
  pending = nil
  exec_command(commands.post_stop)
end

-- Send the JSON via stdin so document text is never a shell argument.
local function put_json(endpoint, body, on_exit)
  return vim.system({
    'curl',
    '-sf',
    '--max-time',
    '10',
    '--write-out',
    '%{http_code}',
    '-X',
    'PUT',
    config.server.url .. endpoint,
    '-H',
    'Content-Type: application/json',
    '--data-binary',
    '@-',
  }, { stdin = vim.json.encode(body) }, on_exit)
end

---Apply the converter settings before sending the first preview.
function M.send_options()
  local options = {
    converter = config.options.server.converter,
    use_asciidoctor_configs = config.options.preview.use_asciidoctor_configs == true,
  }
  local result = put_json('/api/options', { options = options }):wait()
  if result.code ~= 0 then notify.warn('Failed to set the preview options.', { show_check_health = true }) end
end

local function send_pending()
  local body = pending
  pending = nil
  sending = true
  put_json('/api/preview', body, vim.schedule_wrap(function(result)
    sending = false
    if result.code ~= 0 and vim.g.tigion_asciidocPreview_isStarted then
      if result.stdout == '413' then
        notify.warn('Live preview exceeds the 10 MiB request limit. Save the document to refresh the preview.')
      else
        notify.warn('Failed to send the preview to the server.', { show_check_health = true })
      end
    end
    if pending then send_pending() end
  end))
end

---Sends the filepath, position and optional unsaved content to the server.
---@param filepath string The filename with the full path.
---@param position? integer The scroll position for the preview.
---@param content? string The current buffer text.
function M.send_file(filepath, position, content)
  pending = { preview = { filepath = filepath, position = position or -1, content = content } }
  if not sending then send_pending() end
end

---Sends a notification to the server to initiate
---a reload of the preview website.
function M.send_page_notify() exec_command(commands.post_notify_page) end

---Sends a notification to the server to initiate
---a reload of the content of the preview website.
function M.send_content_notify() exec_command(commands.post_notify_body) end

return M
