// Which v4 tools belong to which group, and what words pull a group in. Pure data so it can be tested and tuned without touching the tools themselves.
export const V4_GROUPS={
  memory:{tools:['forget','clear_memory'],desc:'delete or wipe saved memories',re:/\b(forget|erase|wipe|clear|delete)\b.*\b(memor|that|everything|what you know)|\bmemor/},
  todos:{tools:['add_todo','list_todos','complete_todo','remove_todo'],desc:'to-do list',re:/to-?do|\btasks?\b|checklist|chores?|shopping|grocer|\b(add|put)\b.*\blist\b|my list|what should i (do|work)|work on next|prioriti/},
  reminders:{tools:['set_reminder','list_reminders','cancel_reminder'],desc:'reminders and timers',re:/remind|timer|alarm|wake me|\bin \d+ ?(min|hour|sec)|\bat \d/},
  notes:{tools:['save_note','find_notes','delete_note'],desc:'notes',re:/\bnotes?\b|jot|write (this|that|it) down/},
  files:{tools:['create_file','list_files','search_files','read_file','delete_file'],desc:'make/read downloadable files',re:/\bfiles?\b|\btxt\b|\bcsv\b|markdown|\.md\b|export|download|document|spreadsheet|save (this|that|it)|make (me )?an? .*(list|plan|doc)/},
  convo:{tools:['get_conversation'],desc:'recall or summarize our conversation',re:/summar|conversation|we (talked|said|decided|discussed)|earlier|last (hour|time|night)|recap|what did (i|we)/},
  web:{tools:['web_search'],desc:'search the web (slow)',re:/search|look (it )?up|google|research|\bnews\b|latest|who (is|was)|find out|how (do|can|to) i|what('s| is) the (price|score|best)/},
  control:{tools:['set_dnd','set_activity_level'],desc:'do-not-disturb, how chatty',re:/do not disturb|\bdnd\b|\bquiet\b|chatty|speak up|bother me|leave me alone|be (quiet|louder)/},
};
export const CORE_TOOLS=['remember','recall','request_tools'];
export function defineV4(router){
  router.define('core',{tools:CORE_TOOLS,base:true});
  for(const [id,g] of Object.entries(V4_GROUPS)) router.define(id,g);
  return router;
}
