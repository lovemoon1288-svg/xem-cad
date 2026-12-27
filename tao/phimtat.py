# Sinh phím tắt "Linh_Tc": nhận file từ bảng chia sẻ, chép vào bộ nhớ tạm rồi mở trang web
import plistlib
A, B = "6E1B7C52-0F0B-4E0E-9C55-3D0B6D1F0A01", "6E1B7C52-0F0B-4E0E-9C55-3D0B6D1F0A02"
att = lambda v: {"Value": v, "WFSerializationType": "WFTextTokenAttachment"}
out = lambda i, n: att({"OutputUUID": i, "Type": "ActionOutput", "OutputName": n})
act = lambda n, **p: {"WFWorkflowActionIdentifier": "is.workflow.actions." + n, "WFWorkflowActionParameters": p}
wf = {
    "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900", "WFWorkflowClientVersion": "2302.0.4",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 463140863, "WFWorkflowIconGlyphNumber": 59511},
    "WFWorkflowTypes": ["ActionExtension"], "WFQuickActionSurfaces": [], "WFWorkflowHasShortcutInputVariables": True,
    "WFWorkflowHasOutputFallback": False, "WFWorkflowImportQuestions": [],
    "WFWorkflowInputContentItemClasses": ["WFGenericFileContentItem"], "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowNoInputBehavior": {"Name": "WFWorkflowNoInputBehaviorAskForInput", "Parameters": {"ItemClass": "WFGenericFileContentItem"}},
    "WFWorkflowActions": [
        act("base64encode", WFEncodeMode="Encode", WFBase64LineBreakMode="None", WFInput=att({"Type": "ExtensionInput"}), UUID=A),
        act("setclipboard", WFInput=out(A, "Base64 Encoded")),
        act("url", WFURLActionURL="https://lovemoon1288-svg.github.io/xem-cad/#dan", UUID=B),
        act("openurl", WFInput=out(B, "URL")),
    ],
}
plistlib.dump(wf, open("Linh_Tc.goc.shortcut", "wb"), fmt=plistlib.FMT_BINARY)
