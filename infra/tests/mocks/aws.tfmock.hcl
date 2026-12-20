# What the pretended AWS answers where a made-up word is not good enough.

mock_resource "aws_iam_role" {
  defaults = {
    arn = "arn:aws:iam::123456789012:role/pretended"
  }
}
