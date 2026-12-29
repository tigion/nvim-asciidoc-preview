-- Run from the plugin root with: nvim --headless -u NONE -l tests/live-preview.lua
vim.opt.runtimepath:prepend(vim.fn.getcwd())
vim.cmd.runtime('plugin/asciidoc-preview.lua')

local server = require('asciidoc-preview.server')
local preview = require('asciidoc-preview')
local sent = {}
server.start = function() end
server.stop = function() end
server.is_running = function() return true end
server.send_options = function() end
server.send_page_notify = function() end
server.send_file = function(path, position, content)
  table.insert(sent, { path = path, position = position, content = content })
end
preview.open_browser = function() end

local function edit(text, event)
  vim.api.nvim_buf_set_lines(0, 0, -1, false, { text })
  vim.api.nvim_exec_autocmds(event, { buffer = 0 })
end

local path = vim.fn.tempname() .. '.adoc'
vim.cmd.edit(vim.fn.fnameescape(path))
vim.bo.filetype = 'asciidoc'
preview.setup()
preview.start_server()
edit('draft', 'TextChangedI')
vim.wait(1200)
assert(#sent == 1 and sent[1].content == nil, 'save mode should only send the path at startup')
preview.stop_server()

preview.setup({ preview = { refresh = 'live', position = 'start' } })
preview.start_server()
assert(sent[2].content == 'draft', 'opening a modified buffer should show its unsaved text')
edit('first', 'TextChanged')
edit('second', 'TextChangedI')
edit('last', 'TextChangedP')
assert(#sent == 2, 'typing should not send immediately')
assert(vim.wait(2000, function() return #sent > 2 end))
assert(#sent == 3 and sent[3].content == 'last' and sent[3].position == 0)
assert(vim.bo.modified and vim.fn.filereadable(path) == 0, 'preview should never write the document')

edit('manual update', 'TextChangedI')
vim.cmd.AsciiDocPreviewNotify()
assert(#sent == 4 and sent[4].content == 'manual update')
edit('before switch', 'TextChangedI')
vim.cmd.enew({ mods = { hide = true } })
vim.wait(1200)
assert(#sent == 4, 'leaving a buffer should cancel the pending update')
vim.cmd.bprevious()
assert(sent[#sent].content == 'before switch')
edit('before stop', 'TextChangedI')
local count = #sent
preview.stop_server()
vim.wait(1200)
assert(#sent == count, 'stopping should cancel the pending update')
