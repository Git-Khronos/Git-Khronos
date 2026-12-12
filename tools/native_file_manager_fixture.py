"""Owned FileManager1 implementation for a private session bus only."""
import json
import sys
from pathlib import Path

from gi.repository import Gio, GLib

NAME = 'org.freedesktop.FileManager1'
PATH = '/org/freedesktop/FileManager1'
INTERFACE = '''
<node>
  <interface name="org.freedesktop.FileManager1">
    <method name="ShowItems">
      <arg type="as" name="URIs" direction="in"/>
      <arg type="s" name="StartupId" direction="in"/>
    </method>
  </interface>
</node>
'''

def run(ledger):
    bus = Gio.bus_get_sync(Gio.BusType.SESSION)
    spec = Gio.DBusNodeInfo.new_for_xml(INTERFACE)
    loop = GLib.MainLoop()

    def select(_conn, _sender, _path, _iface, method, parameters, invocation):
        uris, startup_id = parameters.unpack()
        with ledger.open('a', encoding='utf-8') as stream:
            stream.write(json.dumps({'method': method, 'uris': uris, 'startupId': startup_id}) + '\n')
        invocation.return_value(GLib.Variant('()', ()))

    def acquired(_bus, _name):
        print('READY', flush=True)

    def lost(_bus, _name):
        loop.quit()

    bus.register_object(PATH, spec.interfaces[0], select, None, None)
    owned = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.DO_NOT_QUEUE, acquired, lost)
    try:
        loop.run()
    finally:
        Gio.bus_unown_name(owned)

if __name__ == '__main__':
    run(Path(sys.argv[1]))
