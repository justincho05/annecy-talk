import Foundation
import Vision
let data = FileHandle.standardInput.readDataToEndOfFile()
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["ko-KR", "en-US"]
let engine = VNImageRequestHandler(data: data)
do {
    try engine.perform([request])
} catch {
    FileHandle.standardError.write(Data("Text recognition unavailable\n".utf8))
    exit(1)
}
for line in request.results ?? [] {
    if let text = line.topCandidates(1).first { print(text.string) }
}
