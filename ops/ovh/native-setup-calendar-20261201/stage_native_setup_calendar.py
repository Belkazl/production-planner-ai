"""Build the native setup-calendar worker candidate, without deploying it."""
import sys
from pathlib import Path


def stage(source,helpers):
    if "_pause_tools={'__name__':'operation_pause_native'}" not in source:
        raise ValueError("native_operation_pause_release_required")
    if "_packing_helper['install_native_operation_segments'] = _pause_tools['install_native_operation_pauses']" not in source:
        raise ValueError("native_operation_pause_install_contract")
    if "<native-setup-calendar-placement>" in source:
        raise ValueError("native_setup_calendar_already_present")
    for label,helper in helpers:
        compile(helper,label,"exec")
        source+="\nexec(compile("+repr(helper)+", "+repr(label)+", 'exec'), _pause_tools)\n"
    source+="""
_native_pause_calendar_install = _packing_helper['install_native_operation_segments']
def _install_native_pauses_and_setups(ga, source_path, pins=None, **options):
    installed = _native_pause_calendar_install(ga, source_path, pins, **options)
    if installed and not pins:
        _pause_tools['install_native_setup_calendar'](ga, SOURCE, pins)
    return installed
_packing_helper['install_native_operation_segments'] = _install_native_pauses_and_setups
"""
    compile(source,"full_runtime_adapter.py","exec")
    return source


if __name__=="__main__":
    if len(sys.argv)!=6:
        raise SystemExit("usage: stage_native_setup_calendar.py ORIGINAL UNIFIED PLACEMENT SETUP CANDIDATE")
    original,unified,placement,setup,candidate=map(Path,sys.argv[1:])
    helpers=[("<unified-operation-calendar>",unified.read_text()),
             ("<native-setup-calendar-placement>",placement.read_text()),
             ("<native-setup-calendar>",setup.read_text())]
    candidate.write_text(stage(original.read_text(),helpers))
    print("NATIVE_SETUP_CALENDAR_CANDIDATE_STAGED")
